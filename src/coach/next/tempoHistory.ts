import type { Segment } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { differences, valueKey, taskCriteria } from '../criteria.ts'
import { completeNotes } from '../performance.ts'

// A generated pattern can be rendered again at a new BPM. Its lead-in and
// terminal silence are fixed, so only the middle is scaled in beat coordinates.
export function tempoSource(id?: string) {
  const match = /^(exercise-\d+-[\d.]+|mora-\d+-[\d.]+-[\d.]+)-([\d.]+)(-.*)?$/.exec(id ?? '')
  if (match && +match[2] > 0)
    return {
      id: match[1] + '-bpm' + (match[3] ?? ''),
      bpm: +match[2],
      lead: match[1].startsWith('mora') ? 0.32 : 0.24,
    }
  if (id?.startsWith('pattern-')) {
    try {
      const { bpm, ...p } = JSON.parse(id.slice(8))
      if (Number.isFinite(bpm) && bpm > 0 && typeof p.score === 'string')
        return { id: 'pattern-' + valueKey(p), bpm, lead: 0.24 }
    } catch {
      /* Opaque user source. */
    }
  }
  return { id }
}
export type TempoTarget = {
  source?: string
  range: Segment
  duration?: number
  key: number
  tempo: number
  bpm: number
  profile: string
}
export function tempoTarget(t: Summary): TempoTarget | undefined {
  const x = t.conditions
  if (!x || !x.range || !t.source || !(x.tempo > 0 && x.bpm > 0)) return
  return {
    source: t.source,
    range: x.range,
    duration: x.span,
    key: x.key,
    tempo: x.tempo,
    bpm: x.bpm,
    profile: t.profile,
  }
}
export const speed = (q: TempoTarget) => Math.round((tempoSource(q.source).bpm ?? q.bpm) * q.tempo * 10) / 10
export function samePhrase(a: TempoTarget, b: TempoTarget) {
  const x = tempoSource(a.source),
    y = tempoSource(b.source)
  if (!x.id || x.id !== y.id || a.profile !== b.profile || a.key !== b.key) return false
  if (!x.bpm && a.bpm !== b.bpm) return false
  const base = x.bpm ?? a.bpm
  const pos = (t: TempoTarget, i: number) => {
    const src = tempoSource(t.source),
      lead = src.lead ?? 0
    if (i === 1 && a.duration && b.duration && t.duration && Math.abs(t.range[i] - t.duration) < 0.05)
      return Infinity
    if (i === 0 && t.range[0] < 0.01) return -1
    return ((t.range[i] * t.tempo - lead) * (src.bpm ?? base)) / base
  }
  return [0, 1].every((i) => pos(a, i) === pos(b, i) || Math.abs(pos(a, i) - pos(b, i)) < 0.05)
}
export function trial(t: Summary) {
  const c = t.conditions,
    o = t.observation,
    a = o?.assessment
  if (
    !c ||
    c.mixed ||
    c.freeTime ||
    !c.checked ||
    !['따라 부르기', '리듬만'].includes(c.intent) ||
    taskCriteria(c).mode === 'pitch'
  )
    return 'timing'
  if (
    !o ||
    !completeNotes(o) ||
    !(o.covered >= 80) ||
    !a ||
    a.excluded ||
    a.reason ||
    a.missing?.length ||
    a.required !== o.targets ||
    a.verified !== a.required ||
    !Number.isFinite(a.pass) ||
    !a.assessed ||
    a.pass == null
  )
    return 'missing'
  return a.pass >= 85 ? 'pass' : 'fail'
}
function comparable(a: Summary, b: Summary) {
  const norm = (t: Summary): Summary => {
    const x = t.conditions!
    return {
      ...t,
      source: 'pattern',
      offset: Math.round((t.offset ?? 0) * x.tempo * 1000) / 1000,
      conditions: {
        ...x,
        range: [0, 1],
        bpm: 1,
        tempo: 1,
        bed: x.sourceBed ?? x.bed,
        checked: true,
        latency: x.checked ? x.latency : 0,
        freeTime: false,
        mixed: false,
      },
    }
  }
  const diff = differences(norm(a), norm(b))
  return !diff.some((k) => k !== 'latency' || (a.conditions?.checked && b.conditions?.checked))
}
export type SpeedStatus = 'consistent' | 'occasional' | 'retry' | 'pending' | 'new'
export function tempoHistory(
  records: Summary[],
  focus: TempoTarget,
  selected?: string,
  steps: number[] = [],
) {
  const used = new Set<string>()
  const attempts = records
    .filter((t) => {
      const target = tempoTarget(t)
      if (!target || !samePhrase(focus, target) || used.has(t.id)) return false
      used.add(t.id)
      return true
    })
    .sort((a, b) => b.created - a.created)
  const reference =
    attempts.find((t) => t.id === selected) ??
    attempts.find((t) => trial(t) === 'pass' || trial(t) === 'fail') ??
    attempts[0]
  const map = new Map<number, Summary[]>(steps.map((step) => [step, []]))
  let excluded = 0
  for (const t of attempts) {
    if (!comparable(t, reference)) {
      excluded++
      continue
    }
    const bpm = speed(tempoTarget(t)!)
    if (!map.has(bpm)) map.set(bpm, [])
    map.get(bpm)!.push(t)
  }
  const rows = Array.from(map, ([bpm, takes]) => {
    const results = takes.map(trial)
    const pass = results.filter((x) => x === 'pass').length,
      fail = results.filter((x) => x === 'fail').length
    const state: SpeedStatus = !takes.length
      ? 'new'
      : results[0] === 'pass' && results[1] === 'pass'
        ? 'consistent'
        : pass
          ? 'occasional'
          : fail
            ? 'retry'
            : 'pending'
    return {
      bpm,
      takes,
      state,
      pass,
      fail,
      pending: results.length - pass - fail,
      timing: results.filter((x) => x === 'timing').length,
    }
  }).sort((a, b) => a.bpm - b.bpm)
  return { rows, reference, excluded, best: rows.filter((x) => x.state === 'consistent').at(-1)?.bpm }
}
