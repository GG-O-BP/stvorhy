import { at, clamp, midi, step, type Frame, type Segment } from '../audio/core.ts'
import type { Summary } from '../history.ts'
import { sameTake, type Book } from './book.ts'
import { drills } from '../audio/exercises.ts'
import { percentile, voiced, within } from './analysis.ts'

type Passage = { start: number; end: number; pitch: number; level: number; spread: number; frames: number }
export function passages(frames: Frame[], range: Segment) {
  const notes: Passage[] = []
  let span: Frame[] = [],
    candidate: Frame[] = []
  function flush() {
    if (span.length >= 5) {
      const heights = span.map((f) => midi(f.hz))
      notes.push({
        start: span[0].t,
        end: span.at(-1)!.t + step,
        pitch: percentile(heights),
        level: percentile(span.map((f) => f.level)),
        spread: 100 * (percentile(heights, 0.9) - percentile(heights, 0.1)),
        frames: span.length,
      })
    }
    span = []
    candidate = []
  }
  for (const f of frames) {
    if (!within(f, range) || !voiced(f)) continue
    const last = candidate.at(-1) ?? span.at(-1)
    if (last && (f.t - last.t > 0.072 || f.boundary === 'start')) flush()
    if (f.boundary === 'join' && span.length) {
      span.push(...candidate, f)
      candidate = []
      continue
    }
    const center = percentile(span.slice(-12).map((v) => midi(v.hz)))
    if (span.length && Math.abs(midi(f.hz) - center) > 0.78) {
      candidate.push(f)
      if (candidate.length >= 4) {
        const next = candidate
        flush()
        span = next
      }
    } else {
      span.push(...candidate, f)
      candidate = []
    }
  }
  flush()
  return notes
}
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
// Semi-global monotone note pairing with explicit insertions and omissions.
// A pitch mistake must not move the whole remainder of a performance.
function matchNotes(g: Passage[], v: Passage[], elastic: boolean) {
  const width = v.length + 1
  if (g.length * width > 4000000) return []
  const back = new Uint8Array((g.length + 1) * width)
  let previous = Float64Array.from({ length: width }, (_, i) => i * 1.2)
  for (let i = 1; i <= g.length; i++) {
    const x = g[i - 1],
      row = new Float64Array(width)
    row[0] = i * 1.2
    for (let j = 1; j < width; j++) {
      const y = v[j - 1],
        dt = Math.abs(x.start - y.start)
      const cost =
        Math.min(1.35, Math.abs(x.pitch - y.pitch) * 0.38) +
        dt / (elastic ? 0.8 : 0.26) +
        0.16 * Math.abs(Math.log((x.end - x.start) / (y.end - y.start)))
      const pair = previous[j - 1] + cost,
        miss = previous[j] + 1.2,
        extra = row[j - 1] + 1.2
      row[j] = Math.min(pair, miss, extra)
      back[i * width + j] = row[j] === pair ? 0 : row[j] === miss ? 1 : 2
    }
    previous = row
  }
  const aligned: { goal: Passage; sung: Passage }[] = []
  for (let i = g.length, j = v.length; i && j;) {
    const dir = back[i * width + j]
    if (dir === 0) aligned.push({ goal: g[i - 1], sung: v[j - 1] })
    if (dir !== 2) i--
    if (dir !== 1) j--
  }
  return aligned.reverse()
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
  const eligible = guide.filter((f) => within(f, range) && voiced(f))
  const pitch = !c?.mixed && (!c?.intent || c.intent === '따라 부르기')
  const rhythm = !c?.mixed && c?.checked && !c.freeTime
  const pairs = c?.mixed ? [] : matchNotes(g, v, !!c?.freeTime)
  const rows = pairs.map(({ goal, sung }) => ({
    t: goal.start,
    end: goal.end,
    cents: pitch ? Math.round(100 * (sung.pitch - goal.pitch)) : undefined,
    onset: rhythm ? Math.round(1000 * (sung.start - goal.start)) : undefined,
    duration: Math.round(1000 * (sung.end - sung.start - (goal.end - goal.start))),
    release: rhythm ? Math.round(1000 * (sung.end - goal.end)) : undefined,
    level: sung.level,
    reference: goal.level,
    spread: sung.spread,
  }))
  const abs = (key: 'onset' | 'duration' | 'cents' | 'release') => {
    const values = rows.flatMap((r) => (r[key] != null ? [Math.abs(r[key])] : []))
    if (values.length) return Math.round(percentile(values))
  }
  const covered = eligible.filter((f) => {
    const x = at(voice, f.t)
    return voiced(x) && Math.abs(x.t - f.t) < step * 0.65
  }).length
  const coverage = eligible.length && !c?.mixed ? Math.round((covered * 100) / eligible.length) : 0
  const clip = raw.filter((f) => f.peak >= -0.2).length
  const stable = coverage >= 55 && !c?.mixed && rows.length > 0 && clip < Math.max(2, raw.length * 0.02)
  const summary: Observation = {
    centers: stable ? abs('cents') : undefined,
    entry: stable ? abs('onset') : undefined,
    release: stable ? abs('release') : undefined,
    length: stable && !c?.freeTime ? abs('duration') : undefined,
    shape: stable
      ? correlate(
          rows.map((r) => r.level),
          rows.map((r) => r.reference),
        )
      : undefined,
    covered: coverage,
    targets: g.length,
    matched: rows.length,
    clip,
    uncertain: raw.filter((f) => f.harmonic || (f.hz && !voiced(f))).length,
  }
  return { summary, rows, stable }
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
    message +=
      ' 같은 조건 ' +
      comparable.length +
      '회 · 최근 일치율 중앙값 ' +
      current +
      '%' +
      (trend == null ? '' : ' · 이전보다 ' + (trend > 0 ? '+' : '') + trend + '%p')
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
