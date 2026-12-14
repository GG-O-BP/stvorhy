import * as ort from 'onnxruntime-web/wasm'
import type { AI } from './core.ts'
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = new URL('/runtime/', self.location.href).href
ort.env.logLevel = 'error'
export async function loadModel(name: string) {
  const resp = await fetch('/models/' + name + '.onnx')
  if (!resp.ok) throw Error(name + ' 모델을 찾지 못했습니다.')
  return ort.InferenceSession.create(await resp.arrayBuffer(), {
    executionProviders: ['wasm'],
    executionMode: 'sequential',
    graphOptimizationLevel: 'all',
  })
}
export async function classifier() {
  const clean = await loadModel('distortion'),
    sing = await loadModel('vibrato')
  return async (pcm: Float32Array): Promise<AI> => {
    const audio = new ort.Tensor('float32', pcm, [1, 4000])
    const { rough } = await clean.run({ audio })
    const { style, vowel, quality } = await sing.run({ audio })
    const scores = [0, 2, 3, 4].map((i) => Number(style.data[i]))
    const p = scores.map((n) => Math.exp(n - Math.max(...scores)))
    const sum = p.reduce((a, b) => a + b)
    const v = Array.from(vowel.data as Float32Array).slice(0, 5)
    return {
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
export async function infer(session: ort.InferenceSession, block: Float32Array) {
  const { y } = await session.run({ x: new ort.Tensor('float32', block, [2, 1, 128, 1024]) })
  return y.data as Float32Array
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
