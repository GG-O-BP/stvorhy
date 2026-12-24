import { type Song, type Frame, type Segment, type Cue, step, midi, clamp } from '../../audio/core.ts'
import { reading } from '../../audio/kana.ts'
import { initials } from '../tools/words.ts'
import { compact } from './finder.ts'
import { notePositions } from '../notes.ts'
import { voiced, selectedFrames } from '../analysis.ts'
import type { SongInfo } from '../../library.ts'
import { bedVersion } from '../criteria.ts'
import type { LogItem } from '../tools/log.ts'
import { day } from '../tools/log.ts'
import { moraSlots } from './mora.ts'
import { originals, aliases as artistNames } from './originals.ts'

export const aliasesFor = (uid: string, logs: LogItem[]) =>
  logs.filter((e) => e.tool === 'N023' && e.source === uid)
type Findable = Pick<Song, 'uid' | 'name' | 'catalog' | 'lyrics' | 'duration'> & {
  profile: string
  id: string
}
export function findSong(info: Findable, profile: string, query: string, extra: LogItem[], display = '') {
  if (info.profile !== profile) return
  const q = compact(query)
  if (!q) return { ok: true }
  const match = (x: string) => compact(x).includes(q) || compact(initials(x)).includes(q)
  const aliases = aliasesFor(info.uid ?? info.id, extra).flatMap((e) => [
    e.text,
    e.tag + e.text,
    ...(e.tag === 'KY' ? ['금영' + e.text] : []),
  ])
  if (info.uid?.startsWith('mora-')) aliases.push(artistNames)
  const official = originals.filter(([name]) => compact(info.name).includes(compact(name))).map((x) => x[1])
  const title = [info.name, display, ...Object.values(info.catalog ?? {}), ...aliases, ...official].some(
    match,
  )
  const cues = info.lyrics?.cues ?? []
  const fragments = cues.map((c) => {
    const v = reading(c)
    return [
      c.original ?? c.text,
      c.spoken ?? v.kana,
      c.kana ?? v.kana,
      c.readingKo ?? v.ko,
      v.roman,
      c.meaning ?? '',
    ].flatMap((x) => [compact(x), compact(initials(x))])
  })
  // Preserve the first timestamp even when a phrase spans several LRC lines.
  for (let n = 0; n < (fragments[0]?.length ?? 0); n++) {
    const words = fragments.map((x) => x[n])
    const pos = words.join('').indexOf(q)
    if (pos < 0) continue
    let i = 0,
      p = 0
    while (i < words.length && p + words[i].length <= pos) p += words[i++].length
    const from = i
    while (i < words.length && p < pos + q.length) p += words[i++].length
    return {
      ok: true,
      r: [cues[from].t, Math.min(cues[Math.max(i, from + 1)]?.t ?? info.duration, info.duration)] as Segment,
      phrase: cues
        .slice(from, i)
        .map((c) => c.original || c.text)
        .join(''),
    }
  }
  return title ? { ok: true } : undefined
}
export const japaneseVowel = (v: string) => 'あいうえお'['aiueo'.indexOf(v)] ?? ''
export function noteWords(frames: Frame[], duration: number, cues: Cue[], a4 = 440) {
  const notes = notePositions(frames, [0, duration])
  const units = cues.flatMap((x, i) => moraSlots(x, i, cues[i + 1]?.t ?? duration))
  let j = 0
  return notes.map((n) => {
    const t = n.start + (n.end - n.start) * 0.35
    while (j < units.length && units[j].range[1] <= t) j++
    const slot = units[j]?.range[0] <= t ? units[j] : undefined
    return {
      ...n,
      pitch: n.pitch - 12 * Math.log2(a4 / 440),
      vowel: slot && slot.origin !== 'draft' ? japaneseVowel(slot.m.vowel) : '',
      text: slot?.cue.original ?? slot?.cue.text ?? '',
    }
  })
}
type Note = ReturnType<typeof noteWords>[number]
export function loadProfile(frames: Frame[], range: Segment, band: Segment, shift = 0, a4 = 440) {
  let bottom = Infinity,
    top = -Infinity,
    low = 0,
    high = 0,
    over = 0,
    longest = 0,
    run = 0,
    rest = 0,
    short = Infinity,
    end = -1
  let lowAt = 0,
    highAt = 0,
    sustained = 0
  const [lo, hi] = band
  const distribution = new Map<number, number>()
  for (const f of selectedFrames(frames, range)) {
    if (!voiced(f)) continue
    const n = Math.round(midi(f.hz, a4) + shift)
    distribution.set(n, (distribution.get(n) ?? 0) + step)
    if (end >= 0 && f.t - end > 0.08) {
      rest += f.t - end
      short = Math.min(short, f.t - end)
    }
    if (n < bottom) {
      bottom = n
      lowAt = f.t
    }
    if (n > top) {
      top = n
      highAt = f.t
    }
    if (n < lo) low += step
    if (n > hi) over += step
    if (n >= hi - 2) {
      run = f.t - end < 0.021 ? run + step : step
      high += step
      if (run > longest) {
        longest = run
        sustained = Math.max(range[0], f.t + step - run)
      }
    } else run = 0
    end = f.t + step
  }
  if (!Number.isFinite(top)) return
  const near = (t: number, length: number): Segment => [
    Math.max(range[0], t - 0.6),
    Math.min(range[1], t + length + 0.7),
  ]
  return {
    bottom,
    top,
    low,
    high,
    over,
    longest,
    rest,
    short: Number.isFinite(short) ? short : undefined,
    lowRange: near(lowAt, 0.65),
    highRange: near(longest ? sustained : highAt, Math.max(0.65, longest)),
    risk: low * 3 + over * 3 + longest + 0.25 * high,
    distribution,
  }
}
export function unknownVowels(notes: Note[], shift: number, logs: LogItem[]) {
  const known = logs.filter((e) => e.tool === 'D06' && e.value != null)
  if (known.length < 3 || !notes.some((n) => n.vowel)) return
  return [
    ...new Set(
      notes
        .filter(
          (n) =>
            n.vowel && !known.some((e) => e.tag === n.vowel && Math.abs(e.value! - n.pitch - shift) <= 1),
        )
        .map((n) => n.vowel),
    ),
  ]
}
export function transpositions(frames: Frame[], duration: number, band: Segment, current: number, a4 = 440) {
  return Array.from({ length: 13 }, (_, i) => i - 6)
    .flatMap((key) => {
      const info = loadProfile(frames, [0, duration], band, key - current, a4)
      return info ? [{ key, ...info }] : []
    })
    .sort((a, b) => a.risk - b.risk || Math.abs(a.key) - Math.abs(b.key))
}
export function actualPitch(original: number, adjustment: number, cents: number) {
  return original + adjustment + cents / 100
}
export function venueShift(absolute: number, original: number, cents = 0) {
  return Math.round(absolute - original - cents / 100)
}
// Convert the stored absolute first note once. Preserve the saved fine adjustment
// where possible, including a different concert A and already-rendered recordings.
export function venueTuning(
  absolute: number,
  original: number,
  savedFine = 0,
  bakedCents = 0,
  savedA = 440,
  currentA = 440,
) {
  const target = absolute + 12 * Math.log2(savedA / currentA)
  const preferred = venueShift(target, original, savedFine)
  const centsAt = (k: number) => Math.round((target - original - k) * 100)
  const fine = centsAt(preferred)
  const key =
    Math.abs(fine) <= 99 && Math.abs(fine - bakedCents) <= 99
      ? preferred
      : venueShift(target, original, bakedCents)
  const cents = centsAt(key)
  return { target, key, cents, relative: cents - bakedCents }
}
export function crossings(notes: Note[], [lo, hi]: Segment) {
  const out: { kind: 'up' | 'down' | 'inside'; index: number; note: Note; range: Segment; speed: number }[] =
    []
  let prior: number | undefined
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    if (i && n.start - notes[i - 1].end > 1) prior = undefined
    const side = n.pitch < lo ? -1 : n.pitch > hi ? 1 : 0
    const pre = prior == null ? 0 : notes[prior].pitch < lo ? -1 : 1
    const kind = side && pre && side !== pre ? (side === 1 ? 'up' : 'down') : !side ? 'inside' : undefined
    if (kind) {
      const begin = kind === 'inside' ? i : prior!
      out.push({
        kind,
        index: i,
        note: n,
        range: [notes[Math.max(0, begin - 1)].start, notes[Math.min(notes.length - 1, i + 1)].end],
        speed: (i - begin + 1) / (n.end - notes[begin].start),
      })
    }
    if (side) prior = i
  }
  return out
}
export function sharedKeys(a: Segment, b: Segment, first: Segment, second: Segment) {
  const allowed = (range: Segment, needed: Segment) =>
    Array.from({ length: 25 }, (_, i) => i - 12).filter(
      (k) => needed[0] + k >= range[0] && needed[1] + k <= range[1],
    )
  const left = allowed(a, first),
    right = allowed(b, second)
  return { left, right, both: left.filter((k) => right.includes(k)) }
}
export function arrangement(
  song: Song,
  key: number,
  tempo: number,
  backingKey: number,
  offset: number,
  identity?: { source: string | false; rate: number; cents: number },
) {
  const version = JSON.stringify([
    song.uid,
    song.bedName,
    identity?.source ?? bedVersion(song.backing),
    Math.round(offset * tempo * 1000),
    backingKey - key,
    ...(identity && (identity.rate !== 1 || identity.cents) ? [identity.rate, identity.cents] : []),
  ])
  return { version, full: JSON.stringify([version, key, tempo]) }
}
export function statusFor(history: LogItem[], v: ReturnType<typeof arrangement>) {
  const selected = history.find((e) => e.data === v.full)
  if (selected) return selected.tag
  return history.some((e) => e.link === v.version && ['backing', 'solo', 'ready'].includes(e.tag))
    ? 'backing'
    : 'practice'
}
export type Query = { vowel?: string; min?: number; leap?: number; run?: number; rest?: boolean; bpm: number }
export function technique(notes: Note[], opt: Query) {
  let missing = !!opt.vowel && !notes.some((n) => n.vowel)
  const count = clamp(opt.run ?? 1, 1, 24)
  const found = notes.flatMap((n, i) => {
    const prev = notes[i - 1]
    if (opt.min != null && n.pitch + 0.25 < opt.min) return []
    if (opt.leap && (!prev || Math.abs(n.pitch - prev.pitch) < opt.leap - 0.2 || n.start - prev.end > 1.5))
      return []
    const head = i - count + 1
    if (head < 0) return []
    const pick = notes.slice(head, i + 1)
    if (
      count > 1 &&
      pick.some((p, j) => p.end - p.start > 0.48 || (j > 0 && p.start - pick[j - 1].end > 0.13))
    )
      return []
    if (opt.rest && pick[0].start - (notes[head - 1]?.end ?? 0) < 60 / opt.bpm - 0.04) return []
    if (opt.vowel && opt.vowel !== n.vowel) {
      if (!n.vowel) missing = true
      return []
    }
    return [{ note: n, range: [notes[Math.max(0, head - 1)].start, n.end] as Segment }]
  })
  return { missing, found }
}
export function actualLength(
  seconds: number,
  tempo: number,
  silence: number,
  include: boolean,
  storedTempo = 1,
) {
  return (Math.max(0, seconds - (include ? 0 : silence)) * storedTempo) / tempo
}
export function shortlist(entries: LogItem[], seconds: number, now = Date.now()) {
  return entries
    .filter((e) => e.tag !== 'used' && e.value != null && e.value <= seconds)
    .map((e) => ({
      e,
      recent: entries.some((k) => k.tag === 'used' && k.link === e.id && day(k.at) === day(now)),
    }))
}
export type TrialPlan = {
  base: number
  choice: number
  band: Segment
  ranges: [Segment, Segment]
  session: string
}
export function trialPoint(plan: TrialPlan) {
  return JSON.stringify([plan.session, plan.base, plan.choice, ...plan.band, ...plan.ranges.flat()])
}
// Key changes may slightly alter the position of a detected extremum.
// Reuse the original two windows for this arrangement, range, key pair and speed.
export function trialPlans(rows: LogItem[], session: string, tempo: number, duration: number) {
  const plans: TrialPlan[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (
      !row.data ||
      seen.has(row.data) ||
      Math.abs(row.tempo - tempo) > 1e-6 ||
      !['try', 'key'].includes(row.tag)
    )
      continue
    seen.add(row.data)
    try {
      const v: unknown = JSON.parse(row.data)
      if (!Array.isArray(v) || v.length !== 9 || v[0] !== session || !v.slice(1).every(Number.isFinite))
        continue
      const [, base, choice, lo, hi, a, b, c, d] = v as [
        string,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ]
      if (
        ![base, lo, hi].every(Number.isInteger) ||
        Math.abs(base) > 5 ||
        Math.abs(choice) !== 1 ||
        lo < 12 ||
        hi > 112 ||
        lo >= hi
      )
        continue
      if (Math.min(a, c) < 0 || Math.max(b, d) > duration + 0.02 || Math.min(b - a, d - c) < 0.25) continue
      plans.push({
        base,
        choice,
        band: [lo, hi],
        ranges: [
          [a, b],
          [c, d],
        ],
        session,
      })
    } catch {
      continue
    }
  }
  return plans
}
export function keyOrder(base: number, next: number, date: number, logs: LogItem[]) {
  const dates = [...new Set([...logs.filter((x) => x.tag === 'key').map((e) => day(e.at)), day(date)])].sort(
    (a, b) => a - b,
  )
  return dates.indexOf(day(date)) % 2 ? [next, base] : [base, next]
}
export function firstBias(logs: LogItem[]) {
  const rows = logs.filter((e) => e.tag === 'key' && e.values?.length === 3)
  const scores = [...new Set(rows.map((e) => day(e.at)))]
    .map((d) => {
      const same = rows.filter((e) => day(e.at) === d)
      const at = (k: number) => same.find((e) => e.values?.[0] === k)
      const a = at(0),
        b = at(1)
      return a && b ? { key: a.key, first: a.values![1] > b.values![1] } : undefined
    })
    .filter((v) => !!v)
  return new Set(scores.map((x) => x.key)).size > 1 && scores.every((x) => x.first)
}
export const songIdentity = (info: SongInfo) => info.uid ?? info.id
