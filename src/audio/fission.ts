import { SR, step, type Frame, type GuideMethod, type GuidePitch } from './core.ts'
import { desktopFission } from './desktop.ts'
import { type Fission } from './separate.ts'
import { readRunpodKey } from './runpodKey.ts'
import { runpodFission, type PodMeter } from './runpod.ts'

type Analysis = { mode: Exclude<GuideMethod, 'solo'>; gate: number }
type Result = {
  frames: Frame[]
  pitch: GuidePitch
  warning?: string
}

async function readAnalysis(bytes: Uint8Array, length: number, { mode }: Analysis) {
  const { gunzipSync } = await import('fflate')
  const output = JSON.parse(new TextDecoder().decode(gunzipSync(bytes))) as Result
  const { pitch, frames } = output
  const count =
    mode === 'swift'
      ? Math.floor(length / (SR * step))
      : mode === 'fcpe'
        ? Math.ceil(Math.round((length * 16000) / SR) / 160)
        : Math.ceil(length / 441)
  if (
    !pitch ||
    pitch.method !== mode ||
    pitch.hz.length !== count ||
    (pitch.confidence.length !== count && !(mode === 'swift' && !pitch.confidence.length)) ||
    !pitch.hz.every(Number.isFinite) ||
    !pitch.confidence.every(Number.isFinite) ||
    !Array.isArray(frames) ||
    frames.length !== Math.floor(length / (SR * step)) ||
    !frames.every((f, i) => f.t === i * step && Number.isFinite(f.hz) && Number.isFinite(f.level))
  )
    throw Error('Runpod · 분석 결과')
  pitch.hz = Float32Array.from(pitch.hz)
  pitch.confidence = Float32Array.from(pitch.confidence)
  return output
}

export async function separateFission(
  left: Float32Array,
  right: Float32Array | undefined,
  { model, effort, runpod, gpu, bgv, dereverb, unmixx }: Fission,
  includeBacking: boolean,
  signal: AbortSignal,
  progress: (fraction: number, meter: PodMeter) => void,
  analysis?: Analysis,
) {
  signal.throwIfAborted()
  if (
    !left.length ||
    (right && right.length !== left.length) ||
    runpod !== !!analysis ||
    ((bgv || dereverb || unmixx) && model !== 'v1-Large')
  )
    throw Error('보컬 분리 입력이 올바르지 않습니다.')
  // The replacement backing, file names and library profile stay on the device.
  const options = [model, effort, includeBacking ? 'all' : 'vocals', right ? 2 : 1]
  if (analysis) options.push(analysis.mode, analysis.gate)
  if (bgv) options.push('gabox')
  if (dereverb) options.push('deeffect')
  if (unmixx) options.push('unmixx')
  const pcm = [left] as Float32Array<ArrayBuffer>[]
  if (right) pcm.push(right as Float32Array<ArrayBuffer>)
  const input = new Blob([options.join(' ') + '\n', ...pcm])
  if (input.size > 512 * 1024 * 1024) throw Error('Stem Fission · PCM')
  const size =
    left.byteLength * (1 + Number(includeBacking) + Number(!!bgv) + Number(!!dereverb) + Number(!!unmixx))
  const data = runpod
    ? await runpodFission(
        await readRunpodKey(),
        (await import('../../tools/fission.py?raw')).default,
        (await import('./pod.generated.ts')).default,
        input,
        size,
        signal,
        progress,
        gpu,
        unmixx ? 'COMMUNITY' : 'SECURE',
        { model, bgv, dereverb, unmixx },
      )
    : await desktopFission(input, signal)
  signal.throwIfAborted()
  if (
    (runpod ? data.byteLength <= size : data.byteLength !== size) ||
    !new Float32Array(data, 0, size / 4).every(Number.isFinite)
  )
    throw Error('보컬 분리 결과가 올바르지 않습니다.')
  let result: Result | undefined
  let duetResult: Result | undefined
  if (analysis) {
    let bytes = new Uint8Array(data, size)
    if (unmixx) {
      if (bytes.length < 5) throw Error('Runpod · UNMIXX')
      const split = new DataView(data, size).getUint32(0, true)
      if (!split || split + 4 >= bytes.length) throw Error('Runpod · UNMIXX')
      duetResult = await readAnalysis(bytes.subarray(4 + split), left.length, analysis)
      bytes = bytes.subarray(4, 4 + split)
    }
    result = await readAnalysis(bytes, left.length, analysis)
  }
  const guide = new Float32Array(data, 0, left.length)
  // The optional planes follow the guide in order: bed, BGV, wet lead, B.
  const chorus = bgv
    ? new Float32Array(data, left.byteLength * (1 + Number(includeBacking)), left.length).slice()
    : undefined
  const end = size - (unmixx ? left.byteLength : 0)
  const duet = unmixx ? new Float32Array(data, end, left.length).slice() : undefined
  const wetGuide = dereverb ? new Float32Array(data, end - left.byteLength, left.length).slice() : undefined
  // Keep wetGuide - guide equal to the shared reverb, even when B is muted.
  if (duet && wetGuide) for (let i = 0; i < duet.length; i++) wetGuide[i] -= duet[i]
  if (includeBacking) {
    left.set(new Float32Array(data, left.byteLength, left.length))
  } else {
    // Scratch reference for local alignment only. Keep the supplied bed encoded.
    const vocal = wetGuide ?? guide
    for (let i = 0; i < left.length; i++)
      left[i] =
        (right ? 0.5 * (left[i] + right[i]) : left[i]) - vocal[i] - (duet?.[i] ?? 0) - (chorus?.[i] ?? 0)
  }
  // The analysis worker must be able to take ownership of just the guide.
  return {
    guide: data.byteLength === left.byteLength ? guide : guide.slice(),
    duet,
    duetResult,
    wetGuide,
    bgv: chorus,
    backing: left,
    result,
  }
}
