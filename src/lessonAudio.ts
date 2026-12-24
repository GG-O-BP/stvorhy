import { tr } from './coach/tools/catalog.ts'
import { excerpt } from './coach/listening.ts'
import type { Studio } from './studio.ts'
import { at, SR, step, db, clamp, type Segment, type Track, type Frame } from './audio/core.ts'
import { currentCue, guideNotes } from './phrase.ts'

export function lessonWindow(s: Studio, atTime?: number) {
  const cues = s.song.lyrics?.cues
  const loop = atTime == null && s.activeLoop && s.loop
  const t = loop ? loop[0] : (atTime ?? s.time)
  const ranges = cues?.length
    ? cues.map((cue, i) => ({ ...cue, end: cues[i + 1]?.t ?? s.duration }))
    : guideNotes(s.song.guide?.frames, s.prefs.a4)
  const here = ranges[Math.max(0, currentCue(ranges, t))]
  const name = here && t < here.end && t >= here.t - 0.5 ? here.text : undefined
  let bars: Segment
  if (loop && loop[1] - loop[0] <= 5) bars = [...loop]
  else if (!loop && name && here.end - here.t > 0.06 && here.end - here.t <= 5)
    bars = [here.t, Math.min(s.duration, here.end)]
  else {
    const start = loop ? t : clamp(t - 0.45, 0, Math.max(0, s.duration - 1.2))
    bars = [start, Math.min(s.duration, start + (loop ? 5 : 1.2))]
  }
  return { bars, name: !loop ? name : undefined }
}

export function shapePair(pcm: Float32Array, amount: number, center: number, source: Float32Array = pcm) {
  // Apply a common peak ceiling to keep the level difference audible.
  const first = pcm.slice(),
    later = source.slice()
  let peak = 0.9
  for (let j = 0; j < later.length; j++) {
    const w = Math.exp(-0.5 * ((j / later.length - center) / 0.15) ** 2)
    if (amount) later[j] *= 10 ** ((w * clamp(amount, -12, 12)) / 20)
    peak = Math.max(peak, Math.abs(first[j]), Math.abs(later[j]))
  }
  if (peak > 0.9)
    for (let j = 0; j < first.length; j++) {
      first[j] *= 0.9 / peak
      later[j] *= 0.9 / peak
    }
  return [first, later]
}

export function slice(track: Track | undefined, range: Segment) {
  return track && excerpt(track, range)
}

export function listenHere(s: Studio, t: number, track: Track | undefined) {
  if (!track || s.mode || s.waiting || s.stage || s.coach.run || s.coach.predict) return false
  const { bars } = lessonWindow(s, t)
  const sample = excerpt(track, bars)
  if (!sample) return false
  s.playFiltered(sample, bars, { rewind: true })
  return true
}

export const signal = (f: Frame | undefined) =>
  !!f && f.hz > 0 && Number.isFinite(f.hz) && !f.harmonic && (f.confidence ?? 1) >= 0.5

// Sample times include the original track offset. Rests never borrow a neighbouring pitch.
export function useAsGuide(s: Studio, part: Segment, altered: Float32Array, name?: string, cents = 0) {
  const source = s.song.student
  if (!source || s.liveOn || s.waiting) return
  const length = altered.length,
    space = Math.round(0.64 * SR),
    span = length / SR
  const samples = new Float32Array(3 * (length + space) + space)
  const starts = [0, 1, 2].map((i) => (space + i * (length + space)) / SR)
  const frames: Frame[] = []
  const cues = name && s.song.lyrics?.cues.length ? starts.map((t) => ({ t, text: name })) : undefined
  for (const t of starts) samples.set(altered, Math.round(t * SR))
  for (let i = 0; i * step < samples.length / SR; i++) {
    const t = i * step
    const n = starts.findIndex((a) => t >= a - 1e-8 && t < a + span - 1e-8)
    const ref = n < 0 ? undefined : at(source.frames, part[0] + t - starts[n])
    const pos = Math.round(t * SR),
      a = Math.max(0, pos - 882),
      b = Math.min(samples.length, pos + 882)
    let sum = 0,
      peak = 0
    for (let j = a; j < b; j++) {
      sum += samples[j] * samples[j]
      peak = Math.max(peak, Math.abs(samples[j]))
    }
    const hz =
      ref &&
      ref.t >= part[0] - step * 0.5 &&
      ref.t < part[1] &&
      signal(ref) &&
      Math.abs(ref.t - (part[0] + t - starts[n])) < step
        ? ref.hz * 2 ** (cents / 1200)
        : 0
    frames.push({
      t,
      hz,
      level: db(Math.sqrt(sum / (b - a))),
      peak: db(peak),
      clarity: hz ? ref!.clarity : 0,
      ring: 0,
      air: 0,
      center: 0,
    })
  }
  const guide = { start: 0, frames, samples }
  if (!frames.some(signal)) {
    s.notify(
      tr(
        '이 구간에서 연습할 음을 찾지 못했습니다.',
        'No reliable notes in this selection.',
        '選択区間に練習できる音がありません。',
      ),
    )
    return
  }
  const src = s.demo
    ? tr('합성 예시', 'Synthetic demo', '合成音声の例')
    : tr('내 녹음', 'My recording', '自分の録音')

  const duration = samples.length / SR
  s.coach.practice(
    {
      kind: '트레이닝',
      name:
        (name ? name + ' · ' : '') +
        src +
        (cents
          ? ' · ' + (cents > 0 ? '+' : '') + cents + ' ct ×3'
          : tr(' · 강약 ×3', ' · Dynamics ×3', ' · 強弱 ×3')),
      duration,
      guide,
      lyrics: cues ? { language: s.song.lyrics?.language ?? 'ko', cues } : undefined,
    },
    s.prefs.bpm,
    true,
    part,
  )
  s.zoom = duration
  s.viewStart = 0
  s.emit()
}
