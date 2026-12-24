import { type Segment, type Song, clamp } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { type Setting, isModel } from '../book.ts'
import { completeNotes, evaluate } from '../performance.ts'
import { passages } from '../notes.ts'
import { corrected, selectedFrames } from '../analysis.ts'
import { bedVersion, differences, taskCriteria, valueKey } from '../criteria.ts'
import { day, daysAfter, recallDate, type LogItem } from '../tools/log.ts'
import { regionCues } from '../tools/words.ts'

export const localDate = (t: number) => {
  const d = new Date(t)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('-')
}
export type Line = { name: string; r: Segment }
export function lines(song: Song): Line[] {
  const cues = regionCues(song.lyrics?.cues ?? [], [0, song.duration], song.duration)
  if (cues.length) return cues.map(({ cue, end }) => ({ name: cue.original || cue.text, r: [cue.t, end] }))
  const notes = passages(song.guide?.frames ?? [], [0, song.duration], true)
  const result: Line[] = []
  for (let i = 0; i < notes.length; i += 8)
    result.push({
      name: '#' + (result.length + 1),
      r: [notes[i].start, Math.min(notes[Math.min(i + 7, notes.length - 1)].end, song.duration)],
    })
  return result
}
export const stages = ['first', 'isolate', 'join', 'solo', 'show'] as const
export type Phase = (typeof stages)[number]
type SessionDay = { at: number; phase: Phase; duration: number; lines: Line[] }
export function calendar(
  song: Song,
  deadline: number,
  weekdays: number[],
  minutes: number,
  start = Date.now(),
) {
  const available: number[] = []
  for (let t = day(start); t <= day(deadline) && t <= daysAfter(start, 730); t = daysAfter(t, 1))
    if (weekdays.includes(new Date(t).getDay())) available.push(t)
  const all = lines(song)
  const list: SessionDay[] = []
  const order: Phase[] =
    available.length >= 5
      ? ['first', ...Array<Phase>(available.length - 4).fill('isolate'), 'join', 'solo', 'show']
      : available.length === 4
        ? ['first', 'isolate', 'solo', 'show']
        : available.length === 3
          ? ['first', 'solo', 'show']
          : available.length === 2
            ? ['first', 'show']
            : available.length
              ? ['show']
              : []
  const todo = [...all],
    cap = minutes * 60
  for (const [i, phase] of order.entries()) {
    const row: SessionDay = { phase, at: available[i], duration: 0, lines: [] }
    if (phase === 'isolate' || (phase === 'first' && available.length < 5)) {
      const left = order.slice(i).filter((x) => x === phase).length
      const target = Math.ceil(todo.length / left)
      for (let j = 0; j < todo.length && row.lines.length < target;) {
        const [a, b] = todo[j].r
        const cost = Math.max(20, 3 * (b - a) + 8)
        if (cost + row.duration > cap) {
          j++
          continue
        }
        row.duration += cost
        row.lines.push(...todo.splice(j, 1))
      }
    } else {
      row.duration = song.duration
      row.lines = [{ name: song.name, r: [0, song.duration] }]
    }
    list.push(row)
  }
  return { list, remaining: todo, short: list.filter((x) => x.duration > cap) }
}
export const tasks = ['warm', 'fix', 'return', 'close'] as const
export type Task = (typeof tasks)[number]
// The plan timer never drives recording. A paused plan carries its remaining
// seconds in values[0], a running plan has an absolute local due time.
export function remainingSeconds(log: Pick<LogItem, 'due' | 'value' | 'values'>, now = Date.now()) {
  return clamp(
    Math.ceil(log.due != null ? (log.due - now) / 1000 : (log.values?.[0] ?? (log.value ?? 7) * 60)),
    0,
    90 * 60,
  )
}
export function compactPlan(minutes: number, finished: string[] = [], minimumSeconds = 5) {
  const budget = Math.max(0, Math.round(minutes * 60))
  let left = budget
  const duration = new Map<Task, number>()
  for (const [phase, min] of [
    ['return', Math.ceil(minimumSeconds) + 5],
    ['fix', 35],
    ['warm', 30],
    ['close', 20],
  ] as const) {
    if (finished.includes(phase) || min > left) continue
    duration.set(phase, min)
    left -= min
  }
  const priority = (['fix', 'warm', 'return', 'close'] as const).filter((t) => duration.has(t))
  for (const phase of priority) {
    const last = phase === priority.at(-1)
    const add = last ? left : Math.floor(left * (phase === 'fix' ? 0.46 : 0.6))
    duration.set(phase, duration.get(phase)! + add)
    left -= add
  }
  const pending = tasks.filter((x) => !finished.includes(x))
  return {
    included: pending.filter((x) => duration.has(x)).map((task) => ({ task, seconds: duration.get(task)! })),
    deferred: pending.filter((x) => !duration.has(x)),
  }
}
export function assistance(t: Summary) {
  const x = t.conditions
  if (!x || x.mixed || isModel(t) || x.intent === '무성' || x.intent === '레이어' || x.intent === '낭독 재현')
    return 'unknown'
  if (x.layer || x.mixLevel || x.guide > 0) return 'guide'
  if (x.aid === '첫 음만') return 'first'
  if (x.support === '시범 뒤' || x.support === '가이드' || x.aid === '시범 전체') return 'guide'
  return 'solo'
}
export const covers = (t: Summary, r: Segment, margin = 0.05) =>
  !!t.conditions && t.conditions.range[0] <= r[0] + margin && t.conditions.range[1] >= r[1] - margin
export type Attempt = { song: Song; take: Summary }
export function lineVersion(song: Song, r: Segment) {
  const frames = selectedFrames(song.guide?.frames ?? [], r)
  return valueKey([
    regionCues(song.lyrics?.cues ?? [], r, song.duration).map(({ cue: c }) => [
      c.t,
      c.original,
      c.text,
      c.kana,
      c.spoken,
      c.marks,
    ]),
    frames.map((f) => [Math.round(f.t * 100), Math.round(f.hz * 2)]),
  ])
}
export function success(t: Summary) {
  const o = t.observation
  return (
    !!o && completeNotes(o) && o.covered >= 80 && (o.assessment?.pass ?? 0) >= 85 && !o.assessment?.reason
  )
}
export function readiness(song: Song, items: Attempt[], key: number, tempo: number) {
  const current = items.filter(
    ({ take: t }) =>
      t.source === song.uid &&
      t.conditions?.key === key &&
      t.conditions.tempo === tempo &&
      assistance(t) !== 'unknown',
  )
  const bed = bedVersion(song.backing)
  return lines(song).map(({ name, r }) => {
    const version = lineVersion(song, r),
      won = new Set<number>()
    let stale = 0,
      help = 0,
      tried = 0
    for (const { song: s, take: t } of current) {
      if (!covers(t, r) || !s.student || !s.guide) continue
      const x = t.conditions!
      if ((x.bed != null && x.bed !== bed) || version !== lineVersion(s, r)) {
        stale++
        continue
      }
      tried++
      if (assistance(t) !== 'solo') {
        help++
        continue
      }
      const edits = t.edits ?? [],
        a4 = t.conditions!.a4
      const res = evaluate(
        corrected(s.student.frames, edits, false, a4),
        corrected(s.guide.frames, edits, true, a4),
        r,
        t.conditions,
        edits,
      )
      if (success({ ...t, observation: res.summary })) won.add(day(t.created))
    }
    const state =
      won.size > 1
        ? 'repeat'
        : won.size
          ? 'solo'
          : !tried
            ? stale
              ? 'changed'
              : 'new'
            : help === tried
              ? 'help'
              : 'retry'
    return { name, r, state, help, days: won.size, tried, stale }
  })
}
export function correctionDelta(t: Summary, u: Summary, before?: number, after?: number, target?: Segment) {
  const diff = differences(t, u).filter(
    (k) => k !== 'range' || !target || !covers(t, target) || !covers(u, target),
  )
  if (diff.length || before == null || after == null) return { diff }
  return { diff, gain: Math.abs(before) - Math.abs(after), change: after - before }
}
export function cueSeries(rows: Summary[], r: Segment) {
  const sorted = rows
    .filter((t) => covers(t, r) && assistance(t) !== 'unknown')
    .sort((a, b) => a.created - b.created)
  const first = sorted[0]
  const next = sorted.find((t) => day(t.created) > day(first.created))
  return { series: sorted, next }
}
export function rotate<T>(items: T[], position: number) {
  const n = items.length
  if (!n || position < 0 || position > n) return
  return { item: items[position % n], returning: position === n }
}
export function reviewQueue(
  entries: LogItem[],
  takes: Summary[],
  budget: number,
  limit: number,
  now = Date.now(),
) {
  const list = entries.filter((e) => e.tool === 'B03' && e.due && !e.done && recallDate(e, entries) <= now)
  const rows = list
    .map((e) => {
      const date = recallDate(e, entries),
        source = takes.find((t) => e.take === t.id)
      const first =
        source &&
        takes
          .filter(
            (t) =>
              t.profile === source.profile &&
              t.source === source.source &&
              t.conditions?.key === source.conditions?.key &&
              t.conditions?.tempo === source.conditions?.tempo &&
              assistance(t) === 'solo' &&
              covers(t, e.range),
          )
          .sort((a, b) => b.created - a.created)[0]
      const urgent =
        !!first?.observation?.assessment && !first.observation.assessment.reason && !success(first)
      const cost = Math.ceil(e.range[1] - e.range[0] + 15)
      const pinned = entries.some((p) => p.tool === 'N019' && p.link === e.id && p.tag === '★')
      return { e, date, cost, pinned, source, urgent }
    })
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Number(b.urgent) - Number(a.urgent) ||
        a.date - b.date ||
        a.cost - b.cost,
    )
  let seconds = budget * 60,
    count = 0
  return rows.map((q) => {
    const reason = !q.source ? 'missing' : count >= limit ? 'count' : q.cost > seconds ? 'budget' : ''
    if (!reason) {
      seconds -= q.cost
      count++
    }
    return { ...q, reason }
  })
}
export function direction(t: Summary) {
  const score = t.observation?.assessment
  if (
    !score ||
    score.reason ||
    !completeNotes(t.observation) ||
    score.signed == null ||
    taskCriteria(t.conditions).mode === 'rhythm'
  )
    return
  return Math.abs(score.signed) <= taskCriteria(t.conditions).cents ? 0 : Math.sign(score.signed)
}
export function vote(t: Summary, pick: number) {
  const d = direction(t)
  if (!d || Math.abs(pick) !== 1) return
  return d === pick
}
export function checkpoint(t: Summary, round: number, rounds: number, tool?: string) {
  return {
    tag: tool ?? '',
    author: 'session',
    text: t.title,
    range: t.conditions?.range ?? ([0, t.seconds] as Segment),
    take: t.id,
    source: t.source,
    link: t.taskId,
    values: [round, rounds, clamp(rounds - round, 0, 12)],
    tempo: t.conditions?.tempo ?? 1,
    key: t.conditions?.key ?? 0,
  }
}
export function settings(s?: string): Setting | undefined {
  if (!s) return
  try {
    const a = JSON.parse(s) as Setting
    const bounded = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi
    if (
      a &&
      typeof a.source === 'string' &&
      typeof a.title === 'string' &&
      bounded(a.tempo, 0.25, 4) &&
      bounded(a.key, -48, 48) &&
      bounded(a.backingKey ?? a.key, -48, 48) &&
      bounded(a.offset, -86400, 86400) &&
      bounded(a.bpm, 20, 400) &&
      bounded(a.count, 0, 64) &&
      Array.isArray(a.range) &&
      a.range.length === 2 &&
      bounded(a.range[0], 0, 86400) &&
      bounded(a.range[1], a.range[0], 86400) &&
      [a.mix.guide, a.mix.backing, a.mix.student].every((v) => bounded(v, 0, 2))
    )
      return a
  } catch {
    return
  }
}
export function methodResults(entries: LogItem[], takes: Summary[], audio?: Attempt[]) {
  const rows = entries.filter((x) => x.tool === 'N022' && x.tag === 'drill')
  const drills = new Set(rows.map((e) => e.take))
  const retry = new Map(
    entries.filter((e) => e.tool === 'N022' && e.tag === 'retry').map((e) => [e.take, e.link]),
  )
  const tracks = new Map(audio?.map((item) => [item.take.id, item.song]))
  return rows.map((e) => {
    const before = takes.find((t) => t.id === e.link)
    // End a method's observation window at the next drill on the same phrase.
    // Explicitly linked retries belong to their own drill even after a switch.
    const until = rows.reduce(
      (n, x) =>
        x.at > e.at && x.source === e.source && x.range[0] < e.range[1] && x.range[1] > e.range[0]
          ? Math.min(n, x.at)
          : n,
      Infinity,
    )
    const after = takes
      .filter(
        (t) =>
          before &&
          t.profile === before.profile &&
          t.source === before.source &&
          !drills.has(t.id) &&
          t.created > e.at &&
          assistance(t) === 'solo' &&
          !isModel(t) &&
          (retry.has(t.id) ? retry.get(t.id) === e.id : t.created < until) &&
          covers(
            t,
            e.range.map((v) => (v * (before.conditions?.tempo ?? 1)) / (t.conditions?.tempo ?? 1)) as Segment,
          ),
      )
      .sort((a, b) => a.created - b.created)
    const first = after.find((t) => day(t.created) === day(e.at)),
      later = after.find((t) => day(t.created) > day(e.at))
    const exact = (t: Summary) =>
      !!t.conditions && t.conditions.range.every((x, i) => Math.abs(e.range[i] - x) < 0.05)
    const assessed = (t: Summary) => {
      if (exact(t)) return t
      const song = tracks.get(t.id),
        x = t.conditions,
        edits = t.edits ?? []
      if (!song?.student || !song.guide || !x || !covers(t, e.range)) return
      const res = evaluate(
        corrected(song.student.frames, edits, false, x.a4),
        corrected(song.guide.frames, edits, true, x.a4),
        e.range,
        x,
        edits,
      )
      return { ...t, observation: res.summary }
    }
    const initial = before && assessed(before)
    const diff = (t?: Summary) => {
      if (!t) return []
      if (!before) return ['missing']
      return differences(before, t).filter(
        (k) =>
          !['guide', 'aid', 'support', 'instruction'].includes(k) &&
          (k !== 'range' || !(initial && assessed(t))),
      )
    }
    const gain = (t?: Summary) => {
      if (!initial || !t || diff(t).length) return
      const measure = assessed(t)
      if (!measure || !successInput(initial) || !successInput(measure)) return
      const a = initial.observation?.assessment?.pass,
        b = measure.observation?.assessment?.pass
      if (a != null && b != null) return b - a
    }
    return {
      e,
      before,
      attempts: after.length,
      first,
      now: gain(first),
      nowDiff: diff(first),
      later,
      laterDiff: diff(later),
      longTerm: gain(later),
    }
  })
}
const successInput = (t: Summary) => completeNotes(t.observation) && !t.observation?.assessment?.reason
