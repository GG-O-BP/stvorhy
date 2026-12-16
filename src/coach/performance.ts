import { format, term } from '../i18n/index.ts'
import { clamp, type Frame, type Segment } from '../audio/core.ts'
import type { Summary } from '../history.ts'
import { sameTake, type Book } from './book.ts'
import { drills } from '../audio/exercises.ts'
import { comparison, percentile, voiced, within } from './analysis.ts'

import { passages, type Passage } from './notes.ts'
export { passages } from './notes.ts'
function correlate(x: number[], y: number[]) {
  if (x.length < 4) return
  const center = (z: number[]) => {
    const m = z.reduce((a, b) => a + b, 0) / z.length
    return z.map((v) => v - m)
  }
  const a = center(x),
    b = center(y)
  const dot = (u: number[], v: number[]) => u.reduce((sum, z, i) => sum + z * v[i], 0)
  if (dot(a, a) < x.length || dot(b, b) < y.length) return
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))
}
// Skipping both notes costs two gaps. No match outside the time bound
// below can improve that cost. Of the remaining pairs, find the maximum
// total savings on a strictly increasing chain in both voice and score.
// One Fenwick prefix maximum per voice note replaces the full traceback
// matrix. Insert each row only after its queries, so a note is never reused.
type Pair = { goal: Passage; sung: Passage }
type Link = Pair & { saved: number; index: number; prior?: Link }
export function matchNotes(g: Passage[], v: Passage[], elastic: boolean) {
  const scale = elastic ? 0.8 : 0.26,
    gap = 1.2
  const tree: (Link | undefined)[] = Array(v.length + 1)
  function best(end: number) {
    let choice: Link | undefined
    for (let i = end; i > 0; i -= i & -i) {
      const item = tree[i]
      if (item && (!choice || item.saved > choice.saved)) choice = item
    }
    return choice
  }
  let from = 0
  for (const goal of g) {
    while (from < v.length && v[from].start < goal.start - 2 * gap * scale) from++
    const row: Link[] = []
    for (let j = from; j < v.length && v[j].start <= goal.start + 2 * gap * scale; j++) {
      const sung = v[j]
      const cost =
        Math.min(1.35, Math.abs(goal.pitch - sung.pitch) * 0.38) +
        Math.abs(goal.start - sung.start) / scale +
        0.16 * Math.abs(Math.log((goal.end - goal.start) / (sung.end - sung.start)))
      if (cost >= 2 * gap) continue
      const prior = best(j)
      row.push({ goal, sung, prior, index: j + 1, saved: (prior?.saved ?? 0) + 2 * gap - cost })
    }
    for (const item of row)
      for (let i = item.index; i <= v.length; i += i & -i) {
        if (tree[i] && tree[i]!.saved >= item.saved) break
        tree[i] = item
      }
  }
  const pairs: Pair[] = []
  for (let item = best(v.length); item; item = item.prior) pairs.push({ goal: item.goal, sung: item.sung })
  return pairs.reverse()
}
export type Observation = {
  centers?: number
  entry?: number
  length?: number
  shape?: number
  release?: number
  covered: number
  targets: number
  matched: number
  clip: number
  uncertain: number
}
export function evaluate(voice: Frame[], guide: Frame[], range: Segment, c?: Summary['conditions']) {
  const g = passages(guide, range),
    v = passages(voice, range)
  const raw = voice.filter((f) => within(f, range))
  const stats = comparison(voice, guide, c?.a4 ?? 440, range)
  const pitch = !c?.mixed && (!c?.intent || c.intent === '따라 부르기')
  const rhythm = !c?.mixed && c?.checked && !c.freeTime
  const pairs = c?.mixed ? [] : matchNotes(g, v, !!c?.freeTime)
  const rows = pairs.map(({ goal, sung }) => ({
    over: sung.clipped >= Math.max(2, sung.frames * 0.02),
    drift: sung.drift == null ? undefined : Math.round(sung.drift),
    t: goal.start,
    end: goal.end,
    heard: sung.start,
    pitch: sung.pitch,
    until: sung.end,
    cents: pitch ? Math.round(100 * (sung.pitch - goal.pitch)) : undefined,
    onset: rhythm ? Math.round(1000 * (sung.start - goal.start)) : undefined,
    duration: Math.round(1000 * (sung.end - sung.start - (goal.end - goal.start))),
    release: rhythm ? Math.round(1000 * (sung.end - goal.end)) : undefined,
    level: sung.level,
    reference: goal.level,
    spread: sung.spread,
  }))
  const supported = rows.filter((row) => !row.over)
  const abs = (key: 'onset' | 'duration' | 'cents' | 'release') => {
    const values = supported.flatMap((r) => (r[key] != null ? [Math.abs(r[key])] : []))
    if (values.length) return Math.round(percentile(values))
  }
  const coverage = c?.mixed ? 0 : (stats.coverage ?? 0)
  const clip = stats.clip
  const stable = !stats.reason && !c?.mixed && supported.length > 0
  const summary: Observation = {
    centers: stable ? abs('cents') : undefined,
    entry: stable ? abs('onset') : undefined,
    release: stable ? abs('release') : undefined,
    length: stable && !c?.freeTime ? abs('duration') : undefined,
    shape: stable
      ? correlate(
          supported.map((r) => r.level),
          supported.map((r) => r.reference),
        )
      : undefined,
    covered: coverage,
    targets: g.length,
    matched: rows.length,
    clip,
    uncertain: raw.filter((f) => f.harmonic || (f.hz && !voiced(f))).length,
  }
  const paired = new Map(pairs.map(({ goal }, i) => [goal, rows[i]]))
  const sung = new Set(pairs.map((p) => p.sung))
  return {
    summary,
    rows,
    stable,
    stats,
    freeTime: !!c?.freeTime,
    notes: c?.mixed ? [] : g.map((goal, i) => ({ number: i + 1, goal, row: paired.get(goal) })),
    unpaired: c?.mixed ? [] : v.filter((note) => !sung.has(note)),
  }
}
export function adapt(b: Book, records: Summary[], bpm: number) {
  const level = ['입문', '기초', '중급', '고급', '전문'].indexOf(b.level)
  const limit = b.comfort ?? [60, 72]
  const focus = b.focus
  const attempted = records
    .filter(
      (r) =>
        r.conditions &&
        !r.conditions.mixed &&
        r.role === '수강생' &&
        !r.conditions.freeTime &&
        r.conditions.intent === '따라 부르기' &&
        r.source?.startsWith('exercise-' + focus + '-'),
    )
    .sort((a, b) => b.created - a.created)
  const last = attempted[0],
    matches = last ? attempted.filter((r) => sameTake(last, r)).slice(0, 6) : []
  const comparable = matches.filter(
    (r) => (r.coverage ?? 0) >= 65 && r.match != null && (!r.observation || r.observation.centers != null),
  )
  const base = last?.conditions?.bpm ?? clamp(bpm + 5 * (level - 2), 55, 155)
  let next = base,
    rounds = 1,
    apply = 0.3,
    message = '첫 연습은 지정한 음역과 수준에서 시작합니다.'
  if (last && comparable[0] !== last)
    message = '최근 녹음의 비교 범위나 입력 상태가 불충분해 난이도를 유지합니다.'
  else if (last && comparable.length < 2) message = '같은 조건에서 한 번 더 녹음하면 다음 연습을 조절합니다.'
  else if (last) {
    const recent = comparable.slice(0, 3),
      older = comparable.slice(3)
    const current = percentile(recent.map((r) => r.match!)),
      prior = percentile(older.map((r) => r.match!))
    const trend = Number.isFinite(prior) ? current - prior : undefined
    const late = percentile(recent.map((r) => r.observation?.entry ?? NaN))
    const ready = recent.every(
      (r) => r.match! >= 85 && (r.coverage ?? 0) >= 80 && (r.observation?.entry ?? 0) < 100,
    )
    if (ready && (!Number.isFinite(trend) || trend! >= -4)) {
      next += 4
      rounds = 2
      apply = 0.44
      message = '연속 녹음이 안정적이어서 속도를 올리고 곡에 적용할 시간을 늘립니다.'
    } else if (current < 62 || late > 125 || (trend != null && trend < -10)) {
      next -= 7
      apply = 0.22
      message = '음정이나 진입 차이가 커져 조금 느리게 한 번씩 나눠 부릅니다.'
    } else message = '같은 속도로 같은 구간을 한 번 더 비교합니다.'
    message =
      term(message) +
      ' ' +
      format('같은 조건 {}회 · 최근 일치율 중앙값 {}%', comparable.length, current) +
      (trend == null ? '' : format(' · 이전보다 {}%p', (trend > 0 ? '+' : '') + trend))
  }
  const available = limit[1] - limit[0],
    extent = Math.max(...drills[focus].seq)
  if (extent + rounds - 1 > available) rounds = 1
  const root = clamp(
    Math.round((limit[0] + limit[1] - extent - rounds + 1) / 2),
    limit[0],
    Math.max(limit[0], limit[1] - extent - rounds + 1),
  )
  const warm = Math.max(1, Math.round(b.minutes * 0.2)),
    song = clamp(Math.round(b.minutes * apply), 1, b.minutes - warm - 1)
  return {
    message,
    bpm: clamp(Math.round(next), 40, 220),
    root,
    rounds,
    limit,
    minutes: [warm, b.minutes - warm - song, song],
    shorten: extent > available,
  }
}
