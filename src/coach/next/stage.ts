import { SR, clamp, type Song, type Segment, type Track } from '../../audio/core.ts'
import { audioClock, barPositions } from '../score.ts'
import { transposeProgression } from '../tools/music.ts'
import type { Book } from '../book.ts'
import type { Summary } from '../../history.ts'
export type SetEntry = Book['sets'][number]
export type StageRole = 'vocal' | 'band' | 'host'
export type StageAction = 'chorus' | 'bridge' | 'wait'
export type StagePlan = {
  role: StageRole
  count: number
  bpm: number
  beats: number
  chorus: number
  bridge: number
  partner: string
  chords: string
  key: number
  click: boolean
  word: boolean
  teacher?: string
}
export type Launched = {
  index: number
  cue: string
  transition?: number
  mix: { guide: number; student: number; backing: number }
  plan: StagePlan
  role: StageRole
  safe: boolean
  cached?: boolean
  teacher?: Track
  lines: ReturnType<typeof chordPro>
  bars: number[]
  pending?: { action: StageAction; at: number; target: number }
  dropped?: boolean
}
export function validStage(p: StagePlan) {
  return (
    !!p &&
    ['vocal', 'band', 'host'].includes(p.role) &&
    [p.count, p.bpm, p.beats, p.chorus, p.bridge, p.key].every(Number.isFinite) &&
    Number.isInteger(p.beats) &&
    p.beats >= 1 &&
    p.beats <= 16 &&
    Number.isInteger(p.count) &&
    p.count >= 0 &&
    p.count <= 8 &&
    p.bpm >= 40 &&
    p.bpm <= 220 &&
    p.chorus >= 0 &&
    p.bridge >= 0 &&
    Math.max(p.chorus, p.bridge) < 86400 &&
    Number.isInteger(p.key) &&
    Math.abs(p.key) <= 60 &&
    typeof p.partner === 'string' &&
    p.partner.length <= 300 &&
    typeof p.chords === 'string' &&
    p.chords.length <= 100000 &&
    typeof p.click === 'boolean' &&
    typeof p.word === 'boolean' &&
    (p.teacher == null || typeof p.teacher === 'string')
  )
}
export function stagePlan(x: SetEntry, take?: Summary): StagePlan {
  if (x.stage && validStage(x.stage)) return x.stage
  const [a, b] = x.range
  const bpm = clamp(take?.conditions?.bpm ?? 100, 40, 220)
  const bar = 240 / bpm
  return {
    role: 'vocal',
    bpm,
    beats: 4,
    count: 0,
    chorus: a,
    bridge: a + Math.floor(((b - a) * 0.5) / bar) * bar,
    partner: '',
    chords: '',
    key: take?.conditions?.backingKey ?? take?.conditions?.key ?? 0,
    click: false,
    word: false,
  }
}
export function barGrid(song: Song, r: Segment, p: StagePlan, tempo = 1) {
  const [a, b] = r
  const sec = song.sheet && audioClock(song.sheet)
  const native =
    sec && song.sheet
      ? barPositions(song.sheet)
          .map((x) => sec(x) / tempo)
          .filter((t) => t > a + 0.0005 && t < b - 0.0005)
      : []
  if (song.sheet) return [a, ...native.filter((t, i) => !i || t - native[i - 1] > 0.0005), b]
  const step = (60 * p.beats) / p.bpm
  return [
    a,
    ...Array.from(
      { length: Math.min(50000, Math.max(0, Math.ceil((b - a) / step) - 1)) },
      (_, i) => a + (i + 1) * step,
    ).filter((t) => t < b - 0.0005),
    b,
  ]
}
export function atBar(bars: number[], value: number) {
  return bars
    .slice(0, -1)
    .reduce((nearest, t) => (Math.abs(t - value) < Math.abs(nearest - value) ? t : nearest), bars[0] ?? value)
}
export function barPlan(plan: StagePlan, bars: number[]) {
  return { ...plan, chorus: atBar(bars, plan.chorus), bridge: atBar(bars, plan.bridge) }
}
export function barJump(bars: number[], plan: StagePlan, action: StageAction, now: number) {
  const at = bars.find((v) => v > now + 0.045)
  if (at == null) return
  const target = action === 'wait' ? at : plan[action]
  if (action !== 'wait' && (target < bars[0] || target >= bars.at(-1)! - 0.025)) return
  return { action, at, target }
}
// This reader displays chord labels. Extended and altered chords need
// transposed roots and slash basses even when the piano cannot voice them.
function stageChord(value: string, shift: number) {
  const parts = value.trim().split(/\s+/)
  return parts
    .map((x) => {
      if (/^N\.?C\.?$/i.test(x)) return x
      const parsed = /^([A-G][b#♭♯]?)(.*?)(?:\/([A-G][b#♭♯]?))?$/.exec(x)
      if (!parsed || !/^(?:maj|min|dim|aug|sus|add|alt|omit|no|[0-9MmΔø°+(),♯♭#b−-]|6\/9)*$/.test(parsed[2]))
        throw Error('ChordPro')
      const [, root, suffix, bass] = parsed
      return (
        transposeProgression(root, shift) + suffix + (bass ? '/' + transposeProgression(bass, shift) : '')
      )
    })
    .join(' ')
}
export function chordPro(raw: string, shift: number, lyricTimes: number[] = [], range: Segment = [0, 600]) {
  // ChordPro text stays text. Only parsed bracket contents pass through transposition.
  const out: { time: number; chords: string[]; words: string; note: string }[] = []
  let note = '',
    time: number | undefined
  const [a, b] = range
  for (const line of raw.trim().split(/\r?\n/)) {
    const src = line.trim()
    if (!src || src.startsWith('#')) continue
    const mark = src.match(/^\{([^}:]+)(?::\s*(.+?))?\}$/)
    if (mark) {
      if (mark[1] === 'time' && mark[2]) {
        const fields = mark[2].trim().split(':')
        if (fields.length <= 3 && fields.every((f, i) => /^\d+(?:\.\d+)?$/.test(f) && (i === 0 || +f < 60)))
          time = fields.reduce((s, f) => s * 60 + Number(f), 0)
      }
      if (['comment', 'c', 'start_of_chorus', 'soc', 'start_of_verse', 'sov'].includes(mark[1]))
        note = mark[2] ?? mark[1]
      continue
    }
    const chords: string[] = []
    const words = src.replace(/\[([^\[\]]{1,30})\]/g, (token, s: string) => {
      try {
        const next = stageChord(s, shift)
        if (!next) return token
        chords.push(shift ? next : s)
        return ''
      } catch {
        return token
      }
    })
    out.push({ time: time ?? lyricTimes[out.length] ?? NaN, words, chords, note })
    note = ''
    time = undefined
  }
  return out
    .map((x, i) => (Number.isFinite(x.time) ? x : { ...x, time: a + ((b - a) * i) / out.length }))
    .filter((x) => x.time >= a && x.time < b)
    .sort((x, y) => x.time - y.time)
}
export function stageLines(p: StagePlan, song: Song, range: Segment, key: number) {
  const times = song.lyrics?.cues.filter((x) => x.t >= range[0] && x.t < range[1]).map((v) => v.t)
  return chordPro(p.chords, key - p.key, times, range)
}
export function currentSection(plan: StagePlan, t: number) {
  const sections = (['chorus', 'bridge'] as const)
    .filter((k) => plan[k] <= t)
    .sort((a, b) => plan[b] - plan[a])
  return sections[0]
}
export function stateAt(e: Launched, time: number) {
  const locate = <T>(a: T[], pos: (v: T) => number) => {
    let lo = 0,
      hi = a.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (pos(a[m]) <= time) lo = m + 1
      else hi = m
    }
    return lo - 1
  }
  const i = locate(e.lines, (x) => x.time)
  const bar = locate(e.bars, (x) => x)
  const next = e.bars[bar + 1]
  return {
    line: e.lines[i],
    future: e.lines[i + 1],
    bar: bar + 1,
    next,
    section: currentSection(e.plan, time),
  }
}
export function lyricVersion(song: Song) {
  const cues = song.lyrics?.cues
  if (!cues?.length) return ''
  let n = 0
  const encoded = JSON.stringify([
    song.lyrics?.language,
    cues.map((v) => [v.t, v.original, v.text, v.kana, v.direction, v.breath]),
  ])
  for (let i = 0; i < encoded.length; i++) n = (Math.imul(n, 31) + encoded.charCodeAt(i)) >>> 0
  return cues.length + ' · ' + n.toString(16).padStart(8, '0')
}
export function checkStage(song: Song | undefined, take: Summary | undefined, range: Segment) {
  if (!song || !take || (take.source && take.source !== song.uid))
    return { ok: false, reason: 'missing' as const }
  const [a, b] = range,
    offset = take.offset ?? 0,
    bed = song.backing
  if (!(a >= 0 && b <= song.duration + 0.025 && b > a + 0.079)) return { ok: false, reason: 'range' as const }
  if (
    !Number.isFinite(offset) ||
    !(bed instanceof Float32Array) ||
    !bed.length ||
    offset >= b ||
    offset + bed.length / SR <= a
  )
    return { ok: false, reason: 'bed' as const }
  const begin = Math.round(a * SR) - Math.round(offset * SR),
    end = Math.round(b * SR) - Math.round(offset * SR)
  const lo = Math.max(0, begin),
    hi = Math.min(bed.length, end)
  let signal = false
  for (let i = lo; i < hi; i++) {
    if (!Number.isFinite(bed[i])) return { ok: false, reason: 'range' as const }
    if (Math.abs(bed[i]) > 0.00001) signal = true
  }
  if (!signal) return { ok: false, reason: 'silent' as const }
  const window = Math.min(3 * SR, end - begin)
  // An intentional positive delay or tail can leave a short rest. Rehearse
  // exactly that silence too, on the same sample grid as the stage player.
  const extract = (from: number) => {
    const clip = new Float32Array(window)
    const i = Math.max(0, from)
    if (i < bed.length && from + window > 0) clip.set(bed.subarray(i, from + window), i - from)
    return clip
  }
  const lead = (lo - begin) / SR,
    tail = (end - hi) / SR
  const ok = lo < begin + window && hi > end - window
  return {
    ok,
    reason: ok ? '' : 'range',
    first: extract(begin),
    last: extract(end - window),
    lead,
    tail,
    lyrics: lyricVersion(song),
    size: bed.byteLength,
  } as const
}
export function stageCopy(s: Song): Song {
  return {
    name: s.name,
    uid: s.uid,
    kind: s.kind,
    duration: s.duration,
    backing: s.backing,
    bedName: s.bedName,
    lyrics: s.lyrics
      ? {
          language: s.lyrics.language,
          cues: s.lyrics.cues.map(({ t, text, original, kana, breath, direction }) => ({
            t,
            text,
            original,
            kana,
            breath,
            direction,
          })),
        }
      : undefined,
    sheet: s.sheet
      ? {
          ...s.sheet,
          parts: s.sheet.parts.map((p) => ({
            ...p,
            notes: p.notes.map(({ start, end, note }) => ({ start, end, note })),
          })),
        }
      : undefined,
  }
}
