// SPDX-License-Identifier: MPL-2.0
// For GPLv3 builds see public/NOTICE.txt and MPL 2.0 section 3.3.
import { at, SR, type Track } from './core.ts'
import { spectrum } from './fft.ts'
import { sameSamples } from './blocks.ts'
import type { NganEngine } from '@wrinh/ngan'
import type { PraatWasmInstance } from 'praat-wasm'
import { wave } from './mix.ts'
export type Engine = NganEngine | PraatWasmInstance
// Formants, HNR and CPPS use the central 200 ms even with a longer FFT.
const voiceHalf = SR / 10

// Return a standalone buffer so a transfer never detaches the original recording.
export function copyAnalysisWindow(samples: Float32Array, mid: number, n: number) {
  const half = Math.max(voiceHalf, n / 2)
  const start = Math.round(mid) - half
  const end = start + 2 * half
  if (start >= 0 && end <= samples.length) return samples.slice(start, end)
  const padded = new Float32Array(2 * half)
  if (end > 0 && start < samples.length)
    padded.set(samples.subarray(Math.max(0, start), end), Math.max(0, -start))
  return padded
}

// Both the lab and the exported table use the closest measured frame on
// the song clock. A muted mixer channel still has its original analysis.
export function analysisPart(
  track: Track | undefined,
  time: number,
  gate: number,
  cfg: { n: number; f0: number },
  transfer: ArrayBuffer[],
) {
  const point = at(track?.frames, time)
  if (!track || !point || point.level <= gate) return null
  const wave = copyAnalysisWindow(track.samples, (point.t - track.start) * SR, cfg.n)
  transfer.push(wave.buffer)
  return { wave, hz: cfg.f0 || point.hz }
}

function regression(x: number[], y: number[]) {
  const count = x.length
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0
  for (let i = 0; i < count; i++) {
    sx += x[i]
    sy += y[i]
    sxx += x[i] ** 2
    sxy += x[i] * y[i]
  }
  const slope = (count * sxy - sx * sy) / (count * sxx - sx * sx || 1)
  return { slope, intercept: (sy - slope * sx) / (count || 1) }
}
// A change to the display FFT or reference F0 does not change the voice
// window. Keep just one exact, private 200 ms snapshot per displayed track.
export class VoiceWindow {
  private samples = new Float32Array(2 * voiceHalf)
  private last?: { engine: Engine; result: ReturnType<typeof voiceMetrics> }
  measure(part: Float32Array, engine: Engine) {
    if (this.last?.engine === engine && sameSamples(this.samples, part)) return this.last.result
    const result = voiceMetrics(part, engine)
    this.samples.set(part)
    this.last = { engine, result }
    return result
  }
}
export function acoustic(
  samples: Float32Array,
  mid: number,
  f0: number,
  n: number,
  ngan: Engine,
  cache?: VoiceWindow,
) {
  const bins = spectrum(samples, mid, n)
  const peak = (hz: number) => {
    const center = Math.round((hz * n) / SR),
      radius = Math.max(1, Math.round((hz * 0.012 * n) / SR))
    let level = -140
    for (let i = Math.max(1, center - radius); i < Math.min(bins.length, center + radius + 1); i++)
      level = Math.max(level, bins[i])
    return level
  }
  const harmonics = f0
    ? Array.from({ length: Math.min(16, Math.floor(SR / (2 * f0))) }, (_, i) => peak((i + 1) * f0))
    : []
  const subs = f0 ? [2, 3, 4].map((i) => peak(f0 / i)) : []
  const x = [],
    y = []
  // Equal weight per third-octave, 125 Hz – 5 kHz. Use mean power density.
  for (let j = 0; j < 16; j++) {
    const low = 125 * 2 ** (j / 3),
      high = low * 2 ** (1 / 3)
    let sum = 0,
      count = 0
    for (let k = Math.ceil((low * n) / SR); k < (high * n) / SR; k++) {
      sum += 10 ** (bins[k] / 10)
      count++
    }
    if (count) {
      x.push(Math.log2(low))
      y.push(10 * Math.log10(sum / count))
    }
  }
  const start = Math.round(mid) - voiceHalf
  const end = start + voiceHalf * 2
  const part =
    start >= 0 && end <= samples.length
      ? samples.subarray(start, end)
      : copyAnalysisWindow(samples, mid, voiceHalf * 2)
  const { cpp, cpps, hnr, formants, engine } = cache ? cache.measure(part, ngan) : voiceMetrics(part, ngan)
  return { engine, bins, harmonics, subs, tilt: regression(x, y).slope, cpp, cpps, hnr, formants, f0 }
}
export type Acoustics = ReturnType<typeof acoustic>

const decimal = (n?: number | null) => (n != null && Number.isFinite(n) ? n.toFixed(1) : '—')
export const harmonicLabels = Array.from({ length: 12 }, (_, i) => 'H' + (i + 1))
export const harmonicLevel = (a: Acoustics | undefined, i: number) => decimal(a?.harmonics[i])
export const acousticRows: (readonly [string, (a: Acoustics) => string])[] = [
  ['기준 F0 · Hz', (x) => decimal(x.f0 || null)],
  ['HNR · dB', (x) => decimal(x.hnr)],
  ['CPP · dB', (x) => decimal(x.cpp)],
  ['CPPS · dB', (x) => decimal(x.cpps)],
  ['틸트 · dB/oct', (x) => decimal(x.tilt)],
  ['H1−H2 · dB', (x) => decimal(x.harmonics[0] - x.harmonics[1])],
  ...[0, 1, 2, 3, 4].map(
    (i) => ['F' + (i + 1) + ' · Hz', (x: Acoustics) => String(x.formants[i] ?? '—')] as const,
  ),
  ...[2, 3, 4].map((k, i) => ['F0/' + k + ' · dB', (x: Acoustics) => decimal(x.subs[i])] as const),
]

function voiceMetrics(part: Float32Array, ngan: Engine) {
  if ('analyzeFormants' in ngan) {
    // Keep the same active PCM for both smoothing windows, HNR and Burg.
    ngan.writeSamples(part)
    const { frames } = ngan.analyzeActiveFormants(SR, {
      timeStep: 0.02,
      maxNumFormants: 5,
      maxFormantFreq: 5500,
    })
    const formants = frames[Math.floor(frames.length / 2)]?.formants.map((v) => Math.round(v.frequency)) ?? []
    const { values } = ngan.analyzeActiveHarmonicity(SR, { method: 'cc', minPitch: 60, timeStep: 0.01 })
    const hnr = values[Math.floor(values.length / 2)]
    const options = {
      timeStep: 0.01,
      pitchFloor: 60,
      peakSearchPitchCeiling: 1000,
      peakSearchPitchFloor: 60,
      timeAveragingWindow: 0,
      quefrencyAveragingWindow: 0,
      subtractTiltBeforeSmoothing: false,
    }
    const { cppsDb: cpp } = ngan.analyzeActiveCpps(SR, options)
    const { cppsDb: cpps } = ngan.analyzeActiveCpps(SR, {
      ...options,
      timeAveragingWindow: 0.02,
      quefrencyAveragingWindow: 0.0005,
    })
    return { cpp, cpps, hnr, formants, engine: 'Ngan' }
  }
  // Native Praat port for WebViews without WasmGC or JS-string builtins.
  try {
    const snd = ngan.readAudio(wave(part).buffer as ArrayBuffer)
    if (!snd) throw Error('Praat could not open the analysis frame')
    const f = snd.toFormantBurg(0.02, 5, 5500, 0.025, 50)
    const formants = [1, 2, 3, 4, 5].map((i) => Math.round(f.getValueAtTime(i, 0.1))).filter((n) => n > 0)
    const hnr = snd.toHarmonicityCc(0.01, 60, 0.1, 4.5).getValue(0.1, 'Linear')
    const ce = ngan.call(snd, 'To PowerCepstrogram...', 60, 0.01, 5000, 50)
    const cpp = Number(
      ngan.call(ce, 'Get CPPS...', false, 0, 0, 60, 1000, 0.05, 'Parabolic', 0.001, 0, 'Straight', 'Robust'),
    )
    const cpps = Number(
      ngan.call(
        ce,
        'Get CPPS...',
        false,
        0.02,
        0.0005,
        60,
        1000,
        0.05,
        'Parabolic',
        0.001,
        0,
        'Straight',
        'Robust',
      ),
    )
    return { cpp, cpps, hnr: hnr === -200 ? null : hnr, formants, engine: 'Praat' }
  } finally {
    ngan.removeAll()
  }
}
