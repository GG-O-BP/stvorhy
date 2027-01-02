import { clamp, SR, type Track } from './core.ts'
import type { Match } from './match.ts'
import { mix } from './mix.ts'

export type BackingSettings = { offset: number; rate: number; key: number; cents: number }
export type Pin = { time: number; source: number }

export function sourceAt(settings: BackingSettings, time: number) {
  return (time - settings.offset) * settings.rate
}

// A pin is in practice seconds. Changing speed pivots the source about that
// point so a verse already in sync stays in sync when aligning the chorus.
export function pivot(rate: number, pin?: Pin) {
  if (!pin) return { rate }
  return { rate, offset: pin.time - pin.source / rate }
}

export function dragBacking(start: BackingSettings, delta: number, time: number, pin?: Pin) {
  if (!pin) return { offset: clamp(Math.round((start.offset + delta) * 1000) / 1000, -60, 60) }
  if (Math.abs(time - pin.time) < 2) return {}
  const source = sourceAt(start, time - delta)
  return pivot(clamp((source - pin.source) / (time - pin.time), 0.7, 1.3), pin)
}

export function proposal(result: Match, tempo: number, guideKey: number, start: number) {
  const next: Partial<BackingSettings> = {}
  if (result.timing) {
    const offset = start + result.timing.offset / tempo
    if (Math.abs(offset) <= 60) Object.assign(next, { rate: result.timing.rate, offset })
  }
  if (result.key != null && Math.abs(result.key + guideKey) <= 12) {
    next.key = result.key + guideKey
    if (result.cents != null) next.cents = result.cents
  }
  return next
}

export const sameRender = (a: BackingSettings, b: BackingSettings) =>
  a.key === b.key && a.rate === b.rate && a.cents === b.cents

// Render just the visible few seconds with context on both sides. An early
// or late backing may be partly or entirely outside the preview window.
export async function previewMix(
  guide: Track,
  bed: Float32Array | undefined,
  from: number,
  length: number,
  offset: number,
  rate: number,
  render?: (clip: Float32Array) => Promise<Float32Array>,
  duet?: Float32Array,
) {
  const voice = new Float32Array(Math.ceil(length * SR))
  const first = Math.round((from - guide.start) * SR)
  if (first < guide.samples.length && first + voice.length > 0)
    voice.set(guide.samples.subarray(Math.max(0, first), first + voice.length), Math.max(0, -first))
  if (duet) {
    const end = Math.min(first + voice.length, duet.length)
    for (let j = Math.max(0, first); j < end; j++) voice[j - first] += duet[j]
  }
  if (!bed) return mix(voice, undefined, 0, 1, 0)
  const start = from - offset
  if (start + length <= 0 || start * rate * SR >= bed.length) return mix(voice, undefined, 0, 0.52, 0)
  if (!render) return mix(voice, bed, start, 0.52, 0.48)
  const begin = Math.max(0, Math.floor((start - 0.35) * rate * SR))
  const end = Math.min(bed.length, Math.ceil((start + length + 0.35) * rate * SR))
  const samples = await render(bed.slice(begin, end))
  return mix(voice, samples, start - begin / (rate * SR), 0.52, 0.48)
}
