import { at, midi, noteName, SR, type Segment, type Song, type Track } from '../audio/core.ts'
import { comparison, voiced, within, percentile } from './analysis.ts'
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
    entry: entry.length ? noteName(percentile(entry)) : '—',
    gap: expected != null && first != null ? Math.round((first - expected) * 1000) : undefined,
    stats: comparison(voice.frames, model, a4, range),
    frames,
  }
}
export function interval(first: Stem, second: Stem, range: Segment) {
  const a = position(first.track, first.part.shift),
    b = position(second.track, second.part.shift)
  const excessive = (frames: typeof a.frames) => {
    const part = frames.filter((f) => within(f, range))
    return part.filter((f) => f.peak >= -0.2).length >= Math.max(2, part.length * 0.02)
  }
  if (excessive(a.frames) || excessive(b.frames)) return
  const gaps = a.frames.flatMap((f) => {
    if (!voiced(f) || !within(f, range)) return []
    const other = at(b.frames, f.t)
    if (!voiced(other) || !within(other, range) || Math.abs(other.t - f.t) > 0.011) return []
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
export type AuditionMode = '내 성부만' | '내 성부 없이' | '저장할 믹스'
export type MixChannel = { samples: Float32Array; start: number; gain: number }
export function bus(
  song: Song,
  stems: Stem[],
  target: Stem,
  mode: AuditionMode | '강조' | '균형',
  offset: number,
  bed: number,
) {
  const solo = stems.some((x) => x.part.solo && !x.part.mute)
  const channels: MixChannel[] = []
  for (const { part, track } of stems) {
    const chosen = target.part.id === part.id
    if (
      mode === '내 성부만' ? !chosen : part.mute || (solo && !part.solo) || (chosen && mode !== '저장할 믹스')
    )
      continue
    if (mode !== '내 성부만' && !part.gain) continue
    channels.push({
      samples: track.samples,
      start: track.start + part.shift / 1000,
      gain: mode === '내 성부만' ? 1 : part.gain * (mode === '강조' ? 0.35 : 1),
    })
  }
  if (mode !== '내 성부만' && song.backing && bed > 0)
    channels.push({ samples: song.backing, start: offset, gain: bed })
  return channels
}

// Time positions are rounded independently on the original sample grid.
// The preview and WAV share this path and allocate only the selected cut.
export function renderPassage(channels: MixChannel[], range: Segment) {
  const first = Math.round(range[0] * SR),
    last = Math.round(range[1] * SR)
  if (last <= first || last - first >= 3600 * SR) throw Error('들을 구간을 확인하세요.')
  const samples = new Float32Array(last - first)
  for (const c of channels) {
    const start = Math.round(c.start * SR) - first
    for (let i = Math.max(0, -start); i < Math.min(samples.length - start, c.samples.length); i++)
      samples[i + start] += c.samples[i] * c.gain
  }
  let peak = 0
  for (const x of samples) peak = Math.max(peak, Math.abs(x))
  if (!peak || !Number.isFinite(peak)) throw Error('이 구간에 들리는 성부나 반주가 없습니다.')
  if (peak > 1) for (let i = 0; i < samples.length; i++) samples[i] /= peak
  return { samples, peak }
}
export function chorus(
  song: Song,
  stems: Stem[],
  target: Stem,
  mode: '강조' | '균형' | '제외' | '믹스',
  offset: number,
  bed: number,
): Song {
  const channels = bus(
    song,
    stems,
    target,
    mode === '믹스' ? '저장할 믹스' : mode === '제외' ? '내 성부 없이' : mode,
    offset,
    bed,
  )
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
