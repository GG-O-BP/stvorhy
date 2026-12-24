import { audioClock, barPositions, type Sheet } from '../score.ts'
import { SR, clamp, type Segment, type Song, type Cue } from '../../audio/core.ts'
import { beatEnd, reading, parseKana, type Mora } from '../../audio/kana.ts'
import { pianoPlan, type Tone } from '../piano.ts'
import { regionCues } from '../tools/words.ts'

import type { JapaneseExample } from './stpr.ts'
export { examples } from './stpr.ts'
export function phraseNotes(example: JapaneseExample, root: number, bpm = example.bpm) {
  const unit = (60 * example.beats) / bpm
  const tones: Tone[] = [],
    cues: Cue[] = []
  let k = 0
  for (const [original, kana, meaning, spoken] of example.words) {
    const text = spoken || kana
    const m = parseKana(text)
    if (!m.length || m.some((x) => x.kind === 'unknown')) throw Error('かな')
    const t = 0.32 + k * unit
    cues.push({
      t,
      text,
      original,
      kana,
      spoken,
      meaning,
      lang: 'ja',
      planned: true,
      plannedEnd: 0.32 + (k + m.length) * unit,
      marks: m.map((_, j) => t + unit * j),
    })
    m.forEach((part, j) => {
      const start = t + unit * j,
        end = start + unit
      const note = root + example.melody[k % example.melody.length]
      if (part.kind !== 'stop') tones.push({ start, end, note, accent: j === 0, text: part.kana })
      k++
    })
  }
  if (!tones.length || k > 300 || bpm < 32 || bpm > 260) throw RangeError('♪')
  return { tones, cues, end: 0.32 + k * unit }
}
export function phrasePlan(example: JapaneseExample, root: number, a4: number, bpm = example.bpm) {
  const { tones, cues, end } = phraseNotes(example, root, bpm)
  const citation = /^https:\/\/www\.uta-net\.com\/song\/(\d+)\/$/.exec(example.citation)?.[1]
  const id = citation ? ['mora', citation, root, a4, bpm].join('-') : undefined
  const plan = pianoPlan(tones, '♩ ' + example.name, a4, id)
  const lyrics: Song['lyrics'] = { language: 'ja', cues }
  // A terminal closure remains a timed rest. It is not a pitch target.
  const render = () => {
    const song = plan.render()
    song.lyrics = lyrics
    if (song.duration < end && song.guide) {
      const pad = new Float32Array(Math.ceil(end * SR))
      pad.set(song.guide.samples)
      song.guide.samples = pad
      song.duration = end
    }
    return song
  }
  return { ...plan, lyrics, duration: Math.max(end, plan.duration), render }
}
export function makePhrase(example: JapaneseExample, root: number, a4: number, bpm = example.bpm) {
  return phrasePlan(example, root, a4, bpm).render()
}
export type Slot = {
  cue: Cue
  index: number
  part: number
  range: Segment
  m: Mora
  origin: 'marked' | 'plan' | 'asr' | 'line' | 'draft'
}
export function moraSlots(cue: Cue, index: number, end: number): Slot[] {
  const { m, ready } = reading(cue)
  if (!ready || (cue.lang && cue.lang !== 'ja') || end <= cue.t) return []
  const marked =
    cue.marks?.length === m.length &&
    cue.marks.every((t, i, a) => t >= cue.t && t < end && (!i || t > a[i - 1]))
  const asr = m.every(
    (x, i) =>
      x.offset != null && x.offset >= 0 && cue.t + x.offset < end && (!i || x.offset > m[i - 1].offset!),
  )
  const origin = marked ? (cue.planned ? 'plan' : 'marked') : asr ? 'asr' : m.length === 1 ? 'line' : 'draft'
  const time = (i: number) =>
    i >= m.length
      ? marked
        ? beatEnd(cue, end)
        : end
      : marked
        ? cue.marks![i]
        : asr
          ? cue.t + m[i].offset!
          : cue.t + (i * (end - cue.t)) / m.length
  return m.map((unit, i) => ({ cue, index, part: i, m: unit, range: [time(i), time(i + 1)], origin }))
}
export function phraseSlots(song: Song, r: Segment) {
  return regionCues(song.lyrics?.cues ?? [], r, song.duration)
    .flatMap(({ cue, i, end }) => moraSlots(cue, i, end))
    .filter((x) => x.range[0] < r[1] && x.range[1] > r[0])
}
export function denseMora(slots: Slot[], window = 1) {
  const verified = slots.filter(
    (q) => q.origin === 'marked' || q.origin === 'plan' || (q.origin !== 'draft' && q.cue.locked),
  )
  let best = 0,
    start = 0,
    j = 0
  if (!(window > 0)) return
  for (let i = 0; i < verified.length; i++) {
    const t = verified[i].range[0]
    while (j < verified.length && verified[j].range[0] < t + window - 1e-6) j++
    if (j - i > best) {
      best = j - i
      start = i
    }
  }
  if (!best) return
  const group = verified.slice(start, start + best),
    t = group[0].range[0]
  return { count: best, rate: best / window, range: [t, t + window] as Segment, group }
}
export const slotID = (q: Slot) => q.index + '-' + q.part
// Every item rotates through the set, with a separate slot for a prior
// miss. A shared assignment id freezes the pattern for demonstration.
export function blanks(n: number, turn: number, missed: number[] = [], assignment = '') {
  let seed = 0
  for (const ch of assignment) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0
  if (n < 1) return []
  const i = assignment ? seed : Math.max(0, Math.floor(turn))
  const out = new Set<number>()
  for (let j = 0; j < n; j += 3) out.add((j + i) % n)
  if (!assignment && i % 2 && missed.length) {
    const x = missed[(i >> 1) % missed.length]
    if (x >= 0 && x < n) out.add(x)
  }
  return [...out]
}
export function cueLead(beats: number, bpm: number, tempo = 1) {
  return (clamp(beats, 0, 4) * 60) / (Math.max(10, bpm) * Math.max(0.1, tempo))
}
// While editing a locally recognized cue, the old display text can be a
// Hangul transcription. Do not let it or its model timestamps override a
// replacement original. Preserve marks when only the spelling changes.
export function editReading(c: Cue, patch: Partial<Pick<Cue, 'original' | 'spoken' | 'kana'>>) {
  const v = { ...c, ...patch }
  if (patch.original != null && patch.original !== (c.original ?? c.text)) {
    v.text = patch.original
    v.mora = undefined
  }
  if (reading(c).kana !== reading(v).kana) {
    v.mora = undefined
    v.marks = undefined
    v.planned = undefined
    v.plannedEnd = undefined
    v.alignment = undefined
    v.readingKo = undefined
    v.allowed = undefined
  } else if (c.mora && reading(v).ready) {
    v.mora = c.mora
  }
  return v
}
export const rephrase = (cues: Cue[], index: number, patch: Partial<Cue>) =>
  cues.map((c, i) => {
    if (i !== index || (c.locked && patch.locked !== false)) return c
    const next = { ...c, ...patch }
    if (reading(c).kana !== reading(next).kana) {
      next.mora = undefined
      next.marks = undefined
      next.planned = undefined
      next.plannedEnd = undefined
      next.alignment = undefined
    }
    return next
  })
export function vowelSpan(c: Cue, end: number): Segment | undefined {
  const start = c.vowel ?? c.alignment?.vowel ?? c.t,
    limit = Math.min(end, ...(c.turns ?? []), c.coda ?? Infinity)
  if (!Number.isFinite(start + limit) || limit - start < 0.12) return
  return [start + 0.03, limit - 0.03]
}

export function partitionWord(cues: Cue[], i: number, at: number, l: string, r: string, duration: number) {
  const word = cues[i],
    next = cues[i + 1]?.t ?? duration
  if (!word || word.locked || !l.trim() || !r.trim() || !Number.isFinite(at) || at <= word.t || at >= next)
    return
  const a: Cue = {
    t: word.t,
    original: l.trim(),
    text: l.trim(),
    breath: word.breath,
    alternate: word.alternate,
  }
  const b: Cue = { t: at, original: r.trim(), text: r.trim() }
  return [...cues.slice(0, i), a, b, ...cues.slice(i + 1)]
}
export function beatLocation(sheet: Sheet | undefined, seconds: number, bpm: number, tempo: number) {
  const at = seconds * tempo
  if (!sheet) {
    const beat = (at * bpm) / 60
    return { bar: 1 + Math.floor(beat / 4), beat: 1 + (beat % 4), meter: 4, source: 'BPM' }
  }
  const edges = barPositions(sheet),
    time = audioClock(sheet)
  const idx = edges.findIndex((b, i) => i > 0 && time(b) > at) - 1
  if (idx < 0 || time(edges[0]) > at) return
  const start = edges[idx]
  let low = start,
    high = edges[idx + 1]
  for (let k = 0; k < 24; k++) {
    const mid = (low + high) / 2
    if (time(mid) <= at) low = mid
    else high = mid
  }
  const meter = sheet.changes?.filter((x) => x.at <= start).at(-1)?.meter ?? sheet.meter
  return { bar: idx + 1, beat: 1 + ((low - start) * meter[1]) / 4, meter: meter[0], source: '♩' }
}
