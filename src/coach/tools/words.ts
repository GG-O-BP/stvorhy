import type { Cue, Segment, Track } from '../../audio/core.ts'
import { hiragana, fromRomaji, morae } from '../../audio/kana.ts'
export function initials(text: string) {
  return Array.from(text, (ch) => {
    const n = ch.charCodeAt(0) - 0xac00
    return n >= 0 && n < 11172 ? 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(n / 588)] : ch
  }).join('')
}
export function memoryText(text: string, stage: number, index = 0) {
  if (stage === 0) return text
  if (stage === 4) return '···'
  if (stage === 3) return initials(text)
  const words = text.split(/\s+/)
  return words
    .map((w, i) => (stage === 1 && (i + index) % 2 === 0 ? '▢' : stage === 1 ? w : w[0] + '…'))
    .join(' ')
}
export function regionCues(cues: Cue[], range: Segment, duration: number) {
  return cues.flatMap((cue, i) => {
    const end = cues[i + 1]?.t ?? duration
    return cue.t < range[1] && end > range[0] ? [{ cue, i, end }] : []
  })
}
// Index by the time and following boundary. A split must not shift saved
// consonant and vowel observations onto an adjacent word.
export function cueMatches(prev: Cue[], next: Cue[]) {
  const lookup = new Map(prev.map((v, i) => [v.t, i]))
  return next.map((v, i) => {
    const k = lookup.get(v.t)
    if (k == null || prev[k + 1]?.t !== next[i + 1]?.t) return -1
    const old = prev[k]
    return old.text === v.text &&
      (old.lang ?? 'ja') === (v.lang ?? 'ja') &&
      old.kana === v.kana &&
      old.spoken === v.spoken
      ? k
      : -1
  })
}
export function keepDiction(previous: Cue[], next: Cue[], voice?: Track['diction']) {
  if (voice) return cueMatches(previous, next).map((i) => (i < 0 ? null : (voice[i] ?? null)))
}
// Keep confirmed positions, breathing and the original written form. Reading
// and alignment data are only reusable for the same pronunciation.
export function correctReading(v: Cue, text: string): Cue {
  if (v.locked || !text.trim() || text === v.text) return v
  return {
    ...v,
    text,
    kana: undefined,
    spoken: undefined,
    readingKo: undefined,
    marks: undefined,
    planned: undefined,
    plannedEnd: undefined,
    mora: undefined,
    allowed: undefined,
    alignment: undefined,
  }
}
export function mergeLine(cues: Cue[], r: Segment, fresh: Cue[]) {
  // An omission before a lock and an insertion after it can leave the
  // count unchanged. Use nearest time on both sides, even for equal counts.
  let pos = 0
  return cues.map((v, j) => {
    if (v.t < r[0] || v.t >= r[1]) return v
    const left = Math.max(r[0], j ? (v.t + cues[j - 1].t) / 2 : r[0])
    const right = Math.min(r[1], cues[j + 1] ? (v.t + cues[j + 1].t) / 2 : r[1])
    let next: Cue | undefined
    while (pos < fresh.length && fresh[pos].t < right) {
      const c = fresh[pos++]
      if (c.t >= left && (!next || Math.abs(c.t - v.t) < Math.abs(next.t - v.t))) next = c
    }
    if (!next || v.locked) return v
    const change = correctReading(v, next.text)
    return {
      ...change,
      original: next.original ?? v.original,
      kana: next.kana ?? change.kana,
      mora: next.mora,
      alignment: undefined,
    }
  })
}
export type VowelReference = {
  source: 'manual' | 'aligned' | 'beat' | 'marked' | 'estimated' | 'lyric'
  at: number
}
// A beat, a recognized mora and a vowel are different reference points.
// Missing interior boundaries cannot be replaced by the first syllable.
export function vowelReference(cue: Cue, part: number, end = Infinity): VowelReference | undefined {
  if (!part && cue.vowel != null && Number.isFinite(cue.vowel)) return { source: 'manual', at: cue.vowel }
  const guide = cue.alignment?.parts ? cue.alignment.parts[part] : !part ? cue.alignment : undefined
  if (guide && guide.evidence >= 0.15 && guide.vowel != null && Number.isFinite(guide.vowel))
    return { source: 'aligned', at: guide.vowel }
  const m = cue.mora?.length || cue.marks?.length ? morae(cue) : []
  if (
    cue.marks?.[part] != null &&
    cue.marks.length === m.length &&
    cue.marks.every((v, i, xs) => v >= cue.t && v < end && (!i || v > xs[i - 1]))
  )
    return { source: cue.planned ? 'beat' : 'marked', at: cue.marks[part] }
  if (
    m[part] &&
    m.every(
      (v, i) =>
        v.offset != null && v.offset >= 0 && cue.t + v.offset < end && (!i || v.offset > m[i - 1].offset!),
    )
  )
    return { source: 'estimated', at: cue.t + m[part].offset! }
  if (!part) return { source: 'lyric', at: cue.t }
}
export function timing(
  voice: Track,
  cues: Cue[],
  i: number,
  checked: boolean,
  confirmedEnd?: number,
  part = 0,
) {
  const cue = cues[i],
    word = voice.diction?.[i],
    d = word?.parts ? word.parts[part] : !part ? word : undefined,
    next = word?.parts?.slice(part + 1).find((x) => x?.vowel != null) ?? voice.diction?.[i + 1]
  if (!d || !(d.evidence >= 0.15) || d.vowel == null || !Number.isFinite(d.vowel)) return
  const reference = vowelReference(cue, part, cues[i + 1]?.t)
  return {
    onset: d.consonant,
    vowel: d.vowel,
    coda: d.coda,
    next: next?.evidence != null && next.evidence >= 0.15 ? next.vowel : undefined,
    reference,
    delta: checked && reference ? Math.round(1000 * (d.vowel - reference.at) + 1e-8) : undefined,
    duration:
      confirmedEnd != null &&
      d.coda != null &&
      confirmedEnd >= d.coda &&
      confirmedEnd <= (next?.vowel ?? Infinity)
        ? Math.round((confirmedEnd - d.coda) * 1000)
        : undefined,
    length:
      d.coda != null && next?.vowel != null && next.evidence >= 0.15 && next.vowel >= d.coda
        ? Math.round(1000 * (next.vowel - d.coda))
        : undefined,
  }
}
type Unit = { t: number; text: string }
export type Difference = { t: number; from: string; to: string }
const canonical = (s: string) =>
  hiragana(s)
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '')
export function lyricUnits(c: Cue): Unit[] {
  const parts = morae(c)
  return parts.length && parts.every((x) => x.kind !== 'unknown')
    ? parts.map((x) => ({ t: c.t + (x.offset ?? 0), text: x.kana }))
    : Array.from(canonical(c.kana || c.text), (text) => ({ t: c.t, text }))
}
// A dictionary entry is only a suggestion. The trainer must explicitly
// approve that reading at the selected occurrence, even for identical kanji.
export function approvedLines(reference: Cue[], heard: Cue[]) {
  let ptr = 0
  return reference.map((c, i) => {
    const next = reference[i + 1]?.t ?? Infinity
    while (ptr < heard.length && heard[ptr].t < c.t - 0.035) ptr++
    const slice: Cue[] = []
    while (ptr < heard.length && heard[ptr].t < next - 0.035) slice.push(heard[ptr++])
    const sung = slice
      .flatMap(lyricUnits)
      .map((x) => x.text)
      .join('')
    const variant = c.allowed?.trim() ?? ''
    const compare = /^[a-zāīūēō'’ -]+$/i.test(variant) ? fromRomaji(variant) : variant
    const main = lyricUnits(c)
      .map((x) => x.text)
      .join('')
    const [min, max] = c.repeat ?? [c.adlib || c.response ? 0 : 1, 1]
    const repeat = main && sung.length % main.length === 0 ? sung.length / main.length : -1
    const approvedRepeat = repeat >= min && repeat <= max && !!main && sung === main.repeat(repeat)
    const omit = !!(c.adlib || c.response) && !sung
    const accepted =
      omit ||
      (approvedRepeat && (repeat !== 1 || !!c.repeat)) ||
      (!!compare &&
        !!sung &&
        (canonical(compare) === sung || canonical(variant) === canonical(slice.map((x) => x.text).join(''))))
    return {
      cue: c,
      sung,
      variant,
      accepted,
      expected: accepted
        ? { ...c, text: sung, spoken: undefined, kana: undefined, mora: undefined }
        : min > 1
          ? { ...c, text: main.repeat(min), spoken: undefined, kana: undefined, mora: undefined }
          : c,
    }
  })
}
// Hirschberg backtracking keeps memory linear in line length. Trim common
// edges first (including the frequent single-character edit in a long line).
function costs(a: Unit[], b: Unit[]) {
  let prev = Uint32Array.from({ length: b.length + 1 }, (_, i) => i),
    curr = prev.slice()
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++)
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + Number(a[i - 1].text !== b[j - 1].text))
    const tmp = prev
    prev = curr
    curr = tmp
  }
  return prev
}
function align(a: Unit[], b: Unit[], out: Difference[]) {
  let start = 0,
    m = a.length,
    n = b.length
  while (start < m && start < n && a[start].text === b[start].text) start++
  while (m > start && n > start && a[m - 1].text === b[n - 1].text) {
    m--
    n--
  }
  if (start || m !== a.length || n !== b.length) {
    a = a.slice(start, m)
    b = b.slice(start, n)
  }
  if (!a.length || !b.length) {
    for (const x of a) out.push({ t: x.t, from: x.text, to: '' })
    for (const y of b) out.push({ t: y.t, from: '', to: y.text })
    return
  }
  if (a.length === 1 || b.length === 1) {
    const single = a.length === 1,
      row = single ? b : a,
      one = single ? a[0] : b[0]
    const match = Math.max(
      0,
      row.findIndex((x) => x.text === one.text),
    )
    row.forEach((unit, i) => {
      const other = i === match ? one.text : ''
      if (unit.text !== other)
        out.push({ t: unit.t, from: single ? other : unit.text, to: single ? unit.text : other })
    })
    return
  }
  const mid = a.length >>> 1,
    left = a.slice(0, mid),
    right = a.slice(mid)
  const u = costs(left, b),
    v = costs([...right].reverse(), [...b].reverse())
  let best = Infinity,
    split = 0
  for (let i = 0; i < u.length; i++) {
    const cost = u[i] + v[b.length - i]
    if (cost < best) {
      best = cost
      split = i
    }
  }
  align(left, b.slice(0, split), out)
  align(right, b.slice(split), out)
}
export function wordDifferences(reference: Cue[], heard: Cue[]) {
  const out: Difference[] = []
  const a = approvedLines(reference, heard).map((x) => x.expected)
  let l = 0,
    r = 0
  // Half-open partitions assign an insertion on a boundary exactly once.
  for (let i = 1; i < a.length; i++) {
    if (!a[i].locked && !a[i - 1].text.includes('\n') && a[i].t - a[i - 1].t < 1.8) continue
    let j = r
    while (j < heard.length && heard[j].t < a[i].t - 0.035) j++
    align(a.slice(l, i).flatMap(lyricUnits), heard.slice(r, j).flatMap(lyricUnits), out)
    l = i
    r = j
  }
  align(a.slice(l).flatMap(lyricUnits), heard.slice(r).flatMap(lyricUnits), out)
  return out
}

// Prefer annotation and line boundaries within a bounded chunk. The decoder
// hears both sides but only the core owns each emission.
export function lyricWindows(cues: Cue[], range: Segment, max = 48) {
  const result: { core: Segment; input: Segment }[] = []
  const [start, end] = range
  if (!Number.isFinite(start + end) || end <= start || max < 1 || end - start > 86400) return result
  for (let left = start; left < end;) {
    const limit = Math.min(end, left + max)
    let right = limit
    if (limit < end) {
      const boundaries = cues.filter(
        (c, i) =>
          c.t > left + max / 2 &&
          c.t <= limit &&
          (c.locked || c.breath || cues[i - 1]?.text.includes('\n') || c.t - (cues[i - 1]?.t ?? c.t) > 0.8),
      )
      right = boundaries.at(-1)?.t ?? limit
    }
    result.push({ core: [left, right], input: [Math.max(start, left - 0.65), Math.min(end, right + 0.65)] })
    left = right
  }
  return result
}
export function appendWindow(
  before: Cue[],
  fresh: Cue[],
  { core: [left, right], input: [base] }: ReturnType<typeof lyricWindows>[number],
) {
  const cues = fresh.map((x) => ({ ...x, t: x.t + base })).filter((c) => c.t >= left && c.t < right)
  const last = before.at(-1)
  if (last && cues[0]?.text === last.text && cues[0].t - last.t < 0.042) cues.shift()
  return before.concat(cues)
}
