import { installed } from './installed.generated.ts'
import { loadPack } from './runtime.ts'
import * as ort from 'onnxruntime-web/wasm'
import type { AI } from './core.ts'
import { transform } from './fft.ts'
import { session } from './runtime.ts'
export async function loadModel(name: string) {
  return session(
    '/models/' + name + '.onnx',
    ['sc-former-256', 'mamba_b', 'mftfa_b', 'fcpe', 'rmvpe', 'romaji', 'beats'].includes(name),
  )
}
// Nine overlapping 64 ms Hann windows cover the same 250 ms as the
// original classifier. Match tools/train_timbre.py without a second resample.
function timbreSpectrum(pcm: Float32Array, magnitude: Float32Array) {
  const fft = transform(1024)
  for (let i = 0; i < 9; i++) {
    const bins = fft.forward(pcm, i * 372)
    for (let j = 0; j < 512; j++) magnitude[i * 512 + j] = Math.sqrt(bins[j * 2] ** 2 + bins[j * 2 + 1] ** 2)
  }
  return magnitude
}
export async function classifier(native?: (bins: Float32Array) => Promise<AI['timbre']>) {
  // These are independent, small CPU graphs. Overlap the local reads and
  // share ORT's WASM backend instead of serialising four cold starts.
  const results = await Promise.allSettled([
    loadModel('distortion'),
    loadModel('vibrato'),
    native
      ? undefined
      : loadModel('timbre').catch((error) => {
          console.warn(error)
          return undefined
        }),
    installed.has('gt') ? loadPack('gt/techniques', false).catch(() => undefined) : undefined,
  ] as const)
  const [cleanResult, singResult, auxiliary, research] = results
  if (cleanResult.status === 'rejected' || singResult.status === 'rejected') {
    // A late sibling can still succeed after the first failure. Wait for all
    // local reads and release them even if the file import continues as DSP.
    await Promise.allSettled(results.map((r) => r.status === 'fulfilled' && r.value?.release()))
    throw cleanResult.status === 'rejected'
      ? cleanResult.reason
      : (singResult as PromiseRejectedResult).reason
  }
  const clean = cleanResult.value,
    sing = singResult.value
  let technique = research.status === 'fulfilled' ? research.value : undefined,
    support = auxiliary.status === 'fulfilled' ? auxiliary.value : undefined
  // One outstanding request per worker. Android transfers ownership to
  // the bridge, whereas WASM can use the same magnitude plane each time.
  let storage = new Float32Array(0)
  function spectrum(pcm: Float32Array) {
    if (!storage.byteLength) storage = new Float32Array(9 * 512)
    return timbreSpectrum(pcm, storage)
  }
  return async (pcm: Float32Array): Promise<AI> => {
    const audio = new ort.Tensor('float32', pcm, [1, 4000])
    const { rough } = await clean.run({ audio })
    const { style, vowel, quality } = await sing.run({ audio })
    const scores = [0, 2, 3, 4].map((i) => Number(style.data[i]))
    const maxScore = Math.max(...scores)
    const p = scores.map((n) => Math.exp(n - maxScore))
    const sum = p.reduce((a, b) => a + b)
    const v = (vowel.data as Float32Array).subarray(0, 5)
    let timbre: AI['timbre']
    const bins = native || support || technique ? spectrum(pcm) : undefined
    let gt: number[] | undefined
    if (technique)
      try {
        gt = Array.from(await predict(technique, bins!, [1, 9, 512], [1, 6]))
      } catch (error) {
        console.warn(error)
        await technique.release()
        technique = undefined
      }
    if (native) {
      try {
        timbre = await native(bins!)
      } catch {
        native = undefined
        support = await loadModel('timbre').catch(() => undefined)
      }
    }
    if (support) {
      try {
        const magnitudes = new ort.Tensor('float32', bins?.byteLength ? bins : spectrum(pcm), [1, 9, 512])
        const { scores } = await support.run({ magnitudes })
        timbre = { belt: Number(scores.data[0]), breathy: Number(scores.data[1]) }
      } catch (error) {
        console.warn(error)
        await support.release().catch(() => {})
        support = undefined
      }
    }
    return {
      timbre,
      gt,
      rough: Number(rough.data[0]),
      belt: p[0] / sum,
      straight: p[2] / sum,
      breathy: p[3] / sum,
      vowel: '아에이오우'[v.indexOf(Math.max(...v))],
      bright: Number(quality.data[0]),
      breath: Number(quality.data[1]),
    }
  }
}
// Single-input audio graphs have different tensor names. Reject mismatched
// assets before interpreting their channel or frame axes.
export async function predict(
  session: ort.InferenceSession,
  data: Float32Array,
  shape: number[],
  output: number[],
) {
  const inputs = { [session.inputNames[0]]: new ort.Tensor('float32', data, shape) }
  const value = (await session.run(inputs))[session.outputNames[0]]
  if (
    value.type !== 'float32' ||
    value.dims.length !== output.length ||
    output.some((d, i) => value.dims[i] !== d)
  )
    throw Error('분석 모델 출력 크기가 올바르지 않습니다.')
  return value.data as Float32Array
}
export async function swift() {
  const model = await loadModel('swift-f0')
  const fmin = new ort.Tensor('float32', [46.875], [])
  const fmax = new ort.Tensor('float32', [2093.75], [])
  return async (pcm: Float32Array) => {
    const audio = new ort.Tensor('float32', pcm, [1, pcm.length])
    const { pitch, confidence } = await model.run({ audio, fmin, fmax })
    return { pitch: pitch.data as Float64Array, confidence: confidence.data as Float32Array }
  }
}
