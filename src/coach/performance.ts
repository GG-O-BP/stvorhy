import { assess, evidence, focusMeasures, taskCriteria, type Assessment } from './criteria.ts'
import { format, term } from '../i18n/index.ts'
import { clamp, frameIndex, type Frame, type Segment } from '../audio/core.ts'
import type { Summary } from '../history.ts'
import { sameTake, type Book } from './book.ts'
import { drills } from '../audio/exercises.ts'
import { comparison, percentile, voiced, type Edit } from './analysis.ts'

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
export function matchNotes(g: Passage[], v: Passage[], elastic: boolean, ignorePitch = false) {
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
        (ignorePitch ? 0 : Math.min(1.35, Math.abs(goal.pitch - sung.pitch) * 0.38)) +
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
  assessment?: Assessment
  issues?: { start: number; end: number; kind: 'pitch' | 'rhythm' | 'hold' }[]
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
type EvaluationInput = [
  voice: Frame[],
  guide: Frame[],
  range: Segment,
  c?: Summary['conditions'],
  edits?: Edit[],
]

export function evaluate(...input: EvaluationInput) {
  return evaluateTake(true, input)
}

export function evaluateForHistory(...input: EvaluationInput) {
  const { stats, summary } = evaluateTake(false, input)
  return { stats, summary }
}

function evaluateTake(review: boolean, [voice, guide, range, c, edits = []]: EvaluationInput) {
  const reference = c?.intent === '낭독 재현' || c?.intent === '가창 표현' ? [] : guide
  // A free take has no targets to match. Segmenting the entire voice is
  // only needed when someone opens the detailed list of unpaired notes.
  const g = passages(reference, range)
  const v = !c?.mixed && (review || g.length) ? passages(voice, range) : []
  let uncertain = 0
  const end = frameIndex(voice, range[1])
  for (let i = frameIndex(voice, range[0]); i < end; i++) {
    const f = voice[i]
    if (f.harmonic || (f.hz && !voiced(f))) uncertain++
  }
  const stats = comparison(voice, reference, c?.a4 ?? 440, range)
  const spec = taskCriteria(c)
  const pitch = spec.mode !== 'rhythm' && !c?.mixed && (!c?.intent || c.intent === '따라 부르기')
  if (!pitch) {
    stats.match = null
    stats.error = null
  }
  const rhythm = !c?.mixed && c?.checked && !c.freeTime
  const pairs = c?.mixed ? [] : matchNotes(g, v, !!c?.freeTime, spec.mode === 'rhythm')
  const rows = pairs.map(({ goal, sung }) => ({
    ...focusMeasures(voice, goal, sung, spec),
    reasons: evidence(voice, goal, sung, c),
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
  const scored = edits.length
    ? rows.filter(
        (row) =>
          edits
            .filter(
              (e) =>
                (e.action === '확인' || e.action === '보류') && e.range[0] < row.end && e.range[1] > row.t,
            )
            .at(-1)?.action !== '보류',
      )
    : rows
  const assessment = assess(scored, spec, stable && !!(pitch || spec.mode === 'rhythm'), g, !!rhythm)
  assessment.excluded = edits.filter(
    (e) => e.action === '제외' && e.range[0] < range[1] && e.range[1] > range[0],
  ).length
  const summary: Observation = {
    assessment,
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
    uncertain,
  }
  const paired = new Map(pairs.map(({ goal }, i) => [goal, rows[i]]))
  const sung = review ? new Set(pairs.map((p) => p.sung)) : undefined
  if (stable && !assessment.reason) {
    summary.issues = []
    for (const [i, goal] of g.entries()) {
      const row = paired.get(goal)
      const mark = (kind: 'hold' | 'rhythm' | 'pitch') =>
        summary.issues!.push({ start: goal.start, end: goal.end, kind })
      if (!row || assessment.missing?.includes(i + 1)) mark('hold')
      else {
        if (
          spec.mode !== 'pitch' &&
          row.onset != null &&
          (Math.abs(row.onset) > spec.entry || Math.abs(row.duration) > spec.length)
        )
          mark('rhythm')
        if (pitch && row.center != null && Math.abs(row.center) > spec.cents) mark('pitch')
      }
    }
  }
  return {
    summary,
    rows,
    stable,
    stats,
    criteria: spec,
    freeTime: !!c?.freeTime,
    notes:
      !review || c?.mixed
        ? []
        : g.map((goal, i) => ({
            number: i + 1,
            goal,
            row: paired.get(goal),
            reasons: paired.get(goal)?.reasons ?? evidence(voice, goal, undefined, c),
          })),
    unpaired: sung ? v.filter((note) => !sung.has(note)) : [],
  }
}
export function completeNotes(obs?: Observation) {
  if (!obs || !obs.targets || obs.matched < obs.targets || obs.clip > 0) return false
  const a = obs.assessment
  return !a || (!a.reason && (a.verified ?? obs.matched) >= (a.required ?? obs.targets))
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
        (r.conditions.intent === '따라 부르기' || r.conditions.criteria?.mode === 'rhythm') &&
        r.source?.startsWith('exercise-' + focus + '-'),
    )
    .sort((a, b) => b.created - a.created)
  const last = attempted[0],
    matches = last ? attempted.filter((r) => sameTake(last, r)).slice(0, 6) : []
  const rating = (r: Summary) => (r.observation?.assessment ? r.observation.assessment.pass : r.match)
  const comparable = matches.filter(
    (r) =>
      (r.coverage ?? 0) >= 65 &&
      rating(r) != null &&
      (!r.observation || completeNotes(r.observation)) &&
      (!r.observation || r.observation.centers != null || r.conditions?.criteria?.mode === 'rhythm'),
  )
  const base = last?.conditions?.bpm ?? clamp(bpm + 5 * (level - 2), 55, 155)
  let next = base,
    rounds = 1,
    apply = 0.3,
    message = '첫 연습은 지정한 음역과 수준에서 시작합니다.'
  const pitchOnly = taskCriteria(last?.conditions).mode === 'pitch'
  const missing = matches
    .slice(0, 3)
    .some((r) => !r.conditions?.checked || (!!r.observation && r.observation.entry == null))
  if (last && !pitchOnly && missing)
    message = '진입을 확인하지 못해 속도를 유지합니다. 지연을 먼저 확인하세요.'
  else if (last?.observation?.assessment?.reason === 'samples')
    message = '과제에 필요한 소리가 부족합니다. 현재 속도로 다시 측정하세요.'
  else if (last && comparable[0] !== last)
    message = '최근 녹음의 비교 범위나 입력 상태가 불충분해 난이도를 유지합니다.'
  else if (last && comparable.length < 2) message = '같은 조건에서 한 번 더 녹음하면 다음 연습을 조절합니다.'
  else if (last) {
    const recent = comparable.slice(0, 3),
      older = comparable.slice(3)
    const current = percentile(recent.map((r) => rating(r)!)),
      prior = percentile(older.map((r) => rating(r)!))
    const trend = Number.isFinite(prior) ? current - prior : undefined
    const late = percentile(recent.map((r) => r.observation?.entry ?? NaN))
    const ready = recent.every(
      (r) =>
        rating(r)! >= 85 &&
        (r.coverage ?? 0) >= 80 &&
        (pitchOnly || !r.observation || r.observation.entry! <= (r.conditions?.criteria?.entry ?? 100)),
    )
    if (ready && (!Number.isFinite(trend) || trend! >= -4)) {
      next += 4
      rounds = 2
      apply = 0.44
      message = pitchOnly
        ? '음정 중심과 검출 범위를 기준으로 속도를 올립니다.'
        : '연속 녹음이 안정적이어서 속도를 올리고 곡에 적용할 시간을 늘립니다.'
    } else if (current < 62 || (!pitchOnly && late > 125) || (trend != null && trend < -10)) {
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
    message: term(message),
    bpm: clamp(Math.round(next), 40, 220),
    root,
    rounds,
    limit,
    minutes: [warm, b.minutes - warm - song, song],
    shorten: extent > available,
  }
}
