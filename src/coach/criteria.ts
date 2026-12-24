import { midi, step, type Frame, type Segment } from '../audio/core.ts'
import { modulation } from '../audio/oscillation.ts'
import type { Summary } from '../history.ts'
import { percentile, selectedFrames, voiced } from './analysis.ts'
import type { Passage } from './notes.ts'

export type Criteria = {
  mode: 'both' | 'pitch' | 'rhythm'
  cents: number
  entry: number
  length: number
  drill?: number
  vibrato?: Segment
  rangeTempo?: number
  expression?: { range: Segment; type: 'rise' | 'fall' | 'turn' }[]
}
export const standard: Criteria = { mode: 'both', cents: 50, entry: 100, length: 140 }
// These windows describe points on the song clock. Keep the saved take immutable.
export function criteriaAtTempo(spec: Criteria, tempo: number): Criteria {
  if (!(tempo > 0 && Number.isFinite(tempo))) return spec
  if (!spec.expression?.length && !spec.vibrato) {
    if (spec.rangeTempo == null) return spec
    const { rangeTempo, ...remaining } = spec
    return remaining
  }
  const from = spec.rangeTempo ?? tempo
  if (from === tempo || !(from > 0 && Number.isFinite(from))) return { ...spec, rangeTempo: tempo }
  const move = ([lo, hi]: Segment): Segment => [(lo * from) / tempo, (hi * from) / tempo]
  return {
    ...spec,
    rangeTempo: tempo,
    expression: spec.expression?.map((e) => ({ ...e, range: move(e.range) })),
    vibrato: spec.vibrato && move(spec.vibrato),
  }
}
export type Effects = { name: string; enabled: boolean; mode: 'mix' | 'left' | 'right' }
export type InputSetup = {
  path?: string
  output?: string
  direct?: boolean
  room?: string
  effects?: Effects
  previousLatency?: number
  previousCheck?: number
  distance?: number
  gain?: number
  agc?: boolean
  noiseSuppression?: boolean
  echo?: boolean
  noise?: number
  checkedAt?: number
  rate?: number
  channel?: string
}
type Conditions = NonNullable<Summary['conditions']>
export function setupKey(x?: InputSetup) {
  if (!x) return ''
  const { distance, gain, agc, noiseSuppression, echo, rate, channel } = x
  return JSON.stringify([distance, gain, agc, noiseSuppression, echo, rate, channel, x.room, routeKey(x)])
}
export function routeKey(x?: InputSetup) {
  const e = x?.effects
  return JSON.stringify([
    x?.path,
    x?.output,
    x?.direct,
    e?.enabled ? e.name : null,
    e?.enabled ? e.mode : null,
  ])
}
export function dryChannel(x?: InputSetup) {
  const e = x?.effects
  if (!e?.enabled || e.mode === 'mix') return
  return e.mode === 'left' ? 0 : 1
}
export function resetDelay(x: InputSetup | undefined, latency: number, checked: boolean): InputSetup {
  return {
    ...x,
    checkedAt: undefined,
    previousLatency: checked || latency !== 0 ? latency : x?.previousLatency,
    previousCheck: checked ? (x?.checkedAt ?? Date.now()) : latency !== 0 ? undefined : x?.previousCheck,
  }
}
// Preserve array order (e.g. successive edits) while comparing named fields by value.
export function valueKey(value: unknown) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  )
}
export function taskCriteria(c?: Conditions): Criteria {
  const spec = c?.criteria ?? standard
  return c?.intent === '리듬만' && spec.mode !== 'rhythm' ? { ...spec, mode: 'rhythm' } : spec
}
export function differences(a: Summary, b: Summary) {
  const x = a.conditions,
    y = b.conditions
  if (!x || !y) return ['unknown']
  const diff: string[] = []
  if (a.profile !== b.profile || !a.source || a.source !== b.source || a.role !== b.role) diff.push('source')
  for (const k of [
    'key',
    'tempo',
    'a4',
    'device',
    'gate',
    'latency',
    'checked',
    'freeTime',
    'intent',
    'guide',
    'backing',
    'plan',
    'support',
    'aid',
    'instruction',
    'part',
    'layer',
    'mixLevel',
    'bpm',
  ] as const)
    if (x[k] !== y[k]) diff.push(k)
  if ((x.backing || y.backing) && (x.bed !== false || y.bed !== false)) {
    for (const k of ['backingKey', 'bed', 'rate', 'cents'] as const) if (x[k] !== y[k]) diff.push(k)
  }
  if (setupKey(x.input) !== setupKey(y.input)) diff.push('input')
  if (!!x.mixed !== !!y.mixed) diff.push('mixed')
  if (a.offset !== b.offset) diff.push('offset')
  if (x.range.some((t, i) => Math.abs(t - y.range[i]) >= 0.05)) diff.push('range')
  for (const k of ['speech', 'criteria'] as const) if (valueKey(x[k]) !== valueKey(y[k])) diff.push(k)
  const edits = (s: Summary) =>
    valueKey(s.edits?.filter((e) => e.action !== '보류' && e.action !== '확인') ?? [])
  if (edits(a) !== edits(b)) diff.push('edits')
  return diff
}
export function bedVersion(samples?: Float32Array) {
  if (!samples) return false as const
  // Lightweight provenance for older projects without an arrangement ID.
  let z = 0
  for (let i = 0; i < samples.length; i += Math.max(1, Math.floor(samples.length / 4096)))
    z = (Math.imul(31, z) + Math.round(samples[i] * 1e6)) | 0
  return samples.length + '-' + z
}
export type Reason = 'mix' | 'leak' | 'clipped' | 'short' | 'silence' | 'gap' | 'latency' | 'uncertain'
export function evidence(voice: Frame[], goal: Passage, sung: Passage | undefined, c?: Conditions) {
  const f = selectedFrames(voice, [goal.start, goal.end])
  const reasons: Reason[] = []
  if (c?.mixed) reasons.push('mix')
  if (f.filter((p) => p.peak >= -0.2).length >= 2) reasons.push('clipped')
  if (f.some((p) => p.leak)) reasons.push('leak')
  if (
    !f.length ||
    f.some((p, i) => i && p.t - f[i - 1].t > step * 4) ||
    f.length * step < (goal.end - goal.start) * 0.6
  )
    reasons.push('gap')
  else if (!f.some((p) => p.level > (c?.gate ?? -60))) reasons.push('silence')
  else if (f.filter(voiced).length < 5) reasons.push('short')
  else if (!sung) reasons.push('uncertain')
  if (!c?.checked && !c?.freeTime) reasons.push('latency')
  return reasons
}
export function focusMeasures(voice: Frame[], goal: Passage, sung: Passage, spec: Criteria) {
  const part = selectedFrames(voice, [sung.start, sung.end]).filter(voiced)
  const expressive = (p: Frame) => spec.expression?.some((e) => p.t >= e.range[0] && p.t < e.range[1])
  const center = part.filter((p) => !expressive(p))
  const deviation = (frames: Frame[]) =>
    frames.length >= 4
      ? Math.round(100 * (percentile(frames.map((p) => midi(p.hz))) - goal.pitch))
      : undefined
  const level = (a: number, b: number) =>
    percentile(part.slice(Math.floor(part.length * a), Math.ceil(part.length * b)).map((p) => p.level))
  const mid = level(0.42, 0.58)
  const vibrato =
    spec.drill === 5 ? modulation(spec.vibrato ? selectedFrames(part, spec.vibrato) : part) : undefined
  return {
    center: spec.expression?.length ? deviation(center) : Math.round(100 * (sung.pitch - goal.pitch)),
    expression: deviation(part.filter(expressive)),
    swell:
      part.length >= 30
        ? Math.round(Math.min(mid - level(0.1, 0.25), mid - level(0.75, 0.9)) * 10) / 10
        : undefined,
    landing: deviation(part.slice(0, 10)),
    vibrato,
  }
}
export type Assessment = {
  /** Required notes in the guide, with unverified inputs kept separate from misses. */
  required?: number
  verified?: number
  passed?: number
  assessed?: number
  missing?: number[]
  excluded?: number
  signed?: number
  high: number
  low: number
  total: number
  pass?: number
  basis: 'pitch' | 'both' | 'rhythm' | 'landing' | 'swell' | 'sustain' | 'vibrato'
  reason?: 'latency' | 'input' | 'samples' | 'expression'
}
type Measured = ReturnType<typeof focusMeasures> & {
  onset?: number
  duration: number
  drift?: number
  over: boolean
  reasons: Reason[]
  t: number
  end: number
}
export function assess(
  rows: Measured[],
  spec: Criteria,
  stable: boolean,
  targets: Passage[],
  checked: boolean,
): Assessment {
  const valid = rows.filter((r) => !r.over && !r.reasons.some((q) => q !== 'latency'))
  const p = valid.flatMap((r) => (r.center == null ? [] : [r.center]))
  const basis =
    spec.mode === 'rhythm'
      ? 'rhythm'
      : (({ 2: 'landing', 3: 'sustain', 4: 'swell', 5: 'vibrato' } as const)[spec.drill as 2 | 3 | 4 | 5] ??
        spec.mode)
  const result: Assessment = {
    basis,
    required: targets.length,
    verified: 0,
    missing: [],
    total: spec.mode === 'rhythm' ? 0 : p.length,
    high: spec.mode === 'rhythm' ? 0 : p.filter((x) => x > 0).length,
    low: spec.mode === 'rhythm' ? 0 : p.filter((x) => x < 0).length,
    signed: spec.mode !== 'rhythm' && p.length ? Math.round(percentile(p)) : undefined,
  }
  const usable = new Set(
    valid
      .filter(
        (r) =>
          (spec.mode === 'rhythm' || r.center != null) &&
          (spec.mode === 'pitch' || (checked && r.onset != null)),
      )
      .map((r) => r.t),
  )
  result.missing = targets.flatMap((g, i) => (usable.has(g.start) ? [] : [i + 1]))
  result.verified = targets.length - result.missing.length
  if (!stable || !valid.length || valid.length < targets.length * 0.65) result.reason = 'input'
  else if (spec.mode !== 'pitch' && (!checked || valid.some((r) => r.onset == null)))
    result.reason = 'latency'
  else {
    let chosen = valid
    if (basis === 'landing') {
      const leaps = new Set(
        targets.filter((g, i) => i && Math.abs(targets[i - 1].pitch - g.pitch) >= 3).map((g) => g.start),
      )
      chosen = valid.filter((r) => leaps.has(r.t))
    }
    if (basis === 'vibrato' && spec.vibrato)
      chosen = valid.filter((r) => r.t < spec.vibrato![1] && r.end > spec.vibrato![0])
    const trials = chosen.map((r) => {
      if (spec.mode !== 'rhythm' && r.center == null) return
      let ok =
        (spec.mode === 'pitch' ||
          (Math.abs(r.onset!) <= spec.entry && Math.abs(r.duration) <= spec.length)) &&
        (spec.mode === 'rhythm' || Math.abs(r.center!) <= spec.cents)
      if (basis === 'swell') return r.swell == null ? undefined : ok && r.swell >= 3
      if (basis === 'sustain')
        return r.drift == null
          ? undefined
          : ok && Math.abs(r.drift) <= spec.cents && Math.abs(r.duration) <= spec.length
      if (basis === 'landing') return r.landing == null ? undefined : ok && Math.abs(r.landing) <= spec.cents
      if (basis === 'vibrato')
        return !r.vibrato
          ? undefined
          : ok && Math.abs(r.vibrato.rate - 5.4) <= 1.2 && r.vibrato.width >= 30 && r.vibrato.width <= 130
      return ok
    })
    if (!trials.length || trials.includes(undefined))
      result.reason = spec.expression?.length && !p.length ? 'expression' : 'samples'
    else {
      result.passed = trials.filter(Boolean).length
      result.pass = Math.round((100 * result.passed) / trials.length)
      result.assessed = trials.length
    }
  }
  return result
}
