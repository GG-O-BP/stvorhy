import { at, midi, noteName, SR, type Segment, type Song, type Track } from '../audio/core.ts'
import { score, voiced, within, percentile } from './analysis.ts'
export type Part = {
  id: string
  take: string
  name: string
  model?: string
  gain: number
  shift: number
  mute: boolean
  solo: boolean
  entry?: number
}
export type Stem = { part: Part; track: Track; model?: Track }
export function position(track: Track, shift: number) {
  const delay = shift / 1000
  return { ...track, start: track.start + delay, frames: track.frames.map((f) => ({ ...f, t: f.t + delay })) }
}
export function individual(stem: Stem, range: Segment, a4: number) {
  const voice = position(stem.track, stem.part.shift)
  const frames = voice.frames.filter((f) => within(f, range) && voiced(f))
  const model = stem.model?.frames.filter((f) => within(f, range) && voiced(f)) ?? []
  const first = frames[0]?.t,
    expected = model[0]?.t
  const entry = frames.slice(0, 10).map((f) => midi(f.hz, a4))
  return {
    first,
    entry: noteName(percentile(entry)),
    gap: expected != null && first != null ? Math.round((first - expected) * 1000) : undefined,
    stats: score(voice.frames, model, a4, range),
    frames,
  }
}
export function interval(first: Stem, second: Stem, range: Segment) {
  const a = position(first.track, first.part.shift),
    b = position(second.track, second.part.shift)
  const gaps = a.frames.flatMap((f) => {
    if (!voiced(f) || !within(f, range)) return []
    const other = at(b.frames, f.t)
    if (!voiced(other) || Math.abs(other.t - f.t) > 0.011) return []
    return [1200 * Math.log2(other.hz / f.hz)]
  })
  if (gaps.length < 6) return
  const center = percentile(gaps)
  return {
    center: Math.round(center),
    spread: Math.round(percentile(gaps, 0.9) - percentile(gaps, 0.1)),
    frames: gaps.length,
  }
}
export function combine(tracks: { samples: Float32Array; start: number; gain: number }[], duration: number) {
  if (!tracks.length || !(duration > 0 && duration < 3600)) throw Error('들을 성부와 길이를 확인하세요.')
  const dst = new Float32Array(Math.ceil(duration * SR))
  for (const tr of tracks) {
    const offset = Math.round(tr.start * SR)
    for (let i = Math.max(0, -offset); i < Math.min(tr.samples.length, dst.length - offset); i++)
      dst[i + offset] += tr.samples[i] * tr.gain
  }
  let peak = 1
  for (const sample of dst) peak = Math.max(peak, Math.abs(sample))
  if (peak > 1) for (let i = 0; i < dst.length; i++) dst[i] /= peak
  return dst
}
export function chorus(
  song: Song,
  stems: Stem[],
  target: Stem,
  mode: '강조' | '균형' | '제외' | '믹스',
  offset: number,
  bed: number,
): Song {
  const solo = stems.some((s) => s.part.solo)
  const active = stems.filter((s) => !s.part.mute && (!solo || s.part.solo))
  const channels = active
    .filter((s) => s !== target || mode === '믹스')
    .map(({ part, track }) => ({
      samples: track.samples,
      start: track.start + part.shift / 1000,
      gain: part.gain * (mode === '강조' ? 0.35 : 1),
    }))
  if (song.backing && bed > 0) channels.push({ samples: song.backing, start: offset, gain: bed })
  if ((mode === '믹스' || mode === '제외') && !channels.some((x) => x.gain))
    throw Error('다른 성부나 반주를 하나 이상 켜세요.')
  const teacher = target.model ?? position(target.track, target.part.shift)
  const guide = {
    start: 0,
    frames: teacher.frames.filter((f) => f.t >= 0 && f.t < song.duration),
    samples: combine([{ ...teacher, gain: 1 }], song.duration),
  }
  return {
    kind: '성부 연습',
    name: song.name + ' · ' + target.part.name,
    duration: song.duration,
    lyrics: song.lyrics,
    guide,
    backing: channels.length ? combine(channels, song.duration) : undefined,
    bedName: '겹친 성부 · 녹음 포함',
  }
}
