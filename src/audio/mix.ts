import { Stretch } from '@soundtouchjs/core'
import { SR, clamp } from './core.ts'
export function resample(x: Float32Array, from: number, to: number) {
  if (from === to) return x
  const out = new Float32Array(Math.round((x.length * to) / from))
  for (let i = 0; i < out.length; i++) {
    const p = (i * from) / to,
      j = Math.floor(p),
      f = p - j
    out[i] = x[j] * (1 - f) + (x[j + 1] ?? 0) * f
  }
  return out
}
export function stretch(x: Float32Array, tempo: number, semitones: number) {
  if (tempo === 1 && semitones === 0) return x
  const pitch = 2 ** (semitones / 12)
  const effect = new Stretch({ sampleRate: SR, createBuffers: true })
  effect.tempo = tempo / pitch
  const out = new Float32Array(Math.round((x.length * pitch) / tempo))
  const input = new Float32Array(16384)
  let start = 0
  for (let i = 0; i < x.length + SR / 2 && start < out.length; i += 8192) {
    for (let j = 0; j < 8192; j++) input[j * 2] = input[j * 2 + 1] = x[i + j] ?? 0
    effect.inputBuffer!.putSamples(input)
    effect.process()
    const buffer = effect.outputBuffer!,
      count = buffer.frameCount
    const stereo = new Float32Array(count * 2)
    buffer.extract(stereo, 0, count)
    buffer.receive(count)
    for (let j = 0; j < count && start < out.length; j++) out[start++] = stereo[j * 2]
  }
  return resample(out, SR * pitch, SR)
}
export function mix(
  input: Float32Array,
  bed: Float32Array | undefined,
  start: number,
  voiceGain: number,
  bedGain: number,
) {
  const result = new Float32Array(input.length)
  let peak = 1
  const offset = Math.round(start * SR)
  for (let i = 0; i < input.length; i++) {
    result[i] = input[i] * voiceGain + (bed?.[i + offset] ?? 0) * bedGain
    peak = Math.max(peak, Math.abs(result[i]))
  }
  if (peak > 1) for (let i = 0; i < result.length; i++) result[i] /= peak
  return result
}
export function wave(samples: Float32Array) {
  const buffer = new ArrayBuffer(44 + samples.length * 2),
    v = new DataView(buffer)
  const word = (i: number, s: string) => {
    for (let j = 0; j < s.length; j++) v.setUint8(i + j, s.charCodeAt(j))
  }
  word(0, 'RIFF')
  v.setUint32(4, buffer.byteLength - 8, true)
  word(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, SR, true)
  v.setUint32(28, 2 * SR, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  word(36, 'data')
  v.setUint32(40, 2 * samples.length, true)
  for (let i = 0; i < samples.length; i++)
    v.setInt16(44 + 2 * i, Math.round(clamp(samples[i], -1, 1) * 32767), true)
  return new Uint8Array(buffer)
}
