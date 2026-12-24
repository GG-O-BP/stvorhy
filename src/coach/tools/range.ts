import { parseKana } from '../../audio/kana.ts'
import { midi, step, type Frame, type Segment } from '../../audio/core.ts'
import { selectedFrames, voiced } from '../analysis.ts'
import { setupKey } from '../criteria.ts'
import type { Summary } from '../../history.ts'
import { evidenceFor } from './progress.ts'
import type { Song } from '../../audio/core.ts'
export function tessitura(data: Frame[], r: Segment, shift: number, high: number, a4 = 440) {
  const frames = selectedFrames(data, r).filter(voiced),
    counts = new Map<number, number>()
  let run = 0,
    longest = 0,
    total = 0,
    prev = -1,
    gap = 0,
    top = -Infinity,
    bottom = Infinity,
    up = 0,
    down = 0,
    peak = 0,
    low = 0
  for (const f of frames) {
    const note = Math.round(midi(f.hz, a4) + shift)
    counts.set(note, (counts.get(note) ?? 0) + step)
    if (prev >= 0 && f.t - prev > step * 2) gap = Math.max(gap, f.t - prev - step)
    if (note >= high) {
      run = f.t - prev < step * 2 ? run + step : step
      total += step
      longest = Math.max(longest, run)
    } else run = 0
    if (note > top) {
      top = note
      up = f.t
    }
    if (note < bottom) {
      bottom = note
      down = f.t
    }
    if (run > peak) {
      peak = run
      low = f.t - run + step
    }
    prev = f.t
  }
  return {
    mode: Array.from(counts).sort((a, b) => b[1] - a[1])[0],
    longest,
    total,
    gap,
    top,
    bottom,
    up: peak ? low : up,
    down,
  }
}
export const layerKey = (v?: Summary) =>
  v?.conditions ? JSON.stringify([v.conditions.device, setupKey(v.conditions.input), v.conditions.gate]) : ''
export function vowelOf(text: string) {
  const vowel = parseKana(text)
    .reverse()
    .find((q) => q.vowel)?.vowel
  if (vowel) return 'あいうえお'['aiueo'.indexOf(vowel)]
  const n = text.charCodeAt(0) - 0xac00
  return n >= 0 && n < 11172 ? 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'[Math.floor(n / 28) % 21] : text
}
export function median(data: number[]) {
  const v = data.filter(Number.isFinite).sort((a, b) => a - b)
  return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2 : NaN
}
type Sample = { range: Segment; ct: number; spread: number; drift?: number }
export function pitchHistory(items: { song: Song; take: Summary }[], firstOnly = false) {
  const groups = new Map<
    string,
    { take: Summary; notes: Sample[]; ct: number; spread: number; drift: number }[]
  >()
  for (const { song, take } of items) {
    if (
      !take.conditions ||
      take.conditions.mixed ||
      take.role !== '수강생' ||
      take.conditions.criteria?.mode === 'rhythm' ||
      ['리듬만', '낭독 재현', '무성', '레이어'].includes(take.conditions.intent)
    )
      continue
    const values = new Map<string, Sample[]>()
    for (const n of evidenceFor(song, take, take.conditions.range)) {
      if (!n.valid || n.row?.cents == null || n.row.center == null) continue
      const key = Math.round(n.goal.pitch) + ' ' + (n.direction < 0 ? '↘' : n.direction > 0 ? '↗' : '→')
      if (firstOnly && values.has(key)) continue
      const a = values.get(key) ?? []
      a.push({ range: n.range, ct: n.row.center, spread: n.row.spread, drift: n.row.drift })
      values.set(key, a)
    }
    for (const [key, notes] of values) {
      const a = groups.get(key) ?? []
      a.push({
        take,
        notes,
        ct: median(notes.map((v) => v.ct)),
        spread: median(notes.map((v) => v.spread)),
        drift: median(notes.map((v) => v.drift ?? NaN)),
      })
      groups.set(key, a)
    }
  }
  return Array.from(groups, ([key, rows]) => ({
    note: +key.split(' ')[0],
    dir: key.split(' ')[1],
    rows,
    count: rows.reduce((s, r) => s + r.notes.length, 0),
    ct: median(rows.map((r) => r.ct)),
    spread: median(rows.map((r) => r.spread)),
    drift: median(rows.map((r) => r.drift)),
  })).sort((a, b) => a.note - b.note || a.dir.localeCompare(b.dir))
}
