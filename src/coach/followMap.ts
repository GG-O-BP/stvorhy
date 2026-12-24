import { clamp, midi, SR, type Frame, type Segment, type Song } from '../audio/core.ts'

export type StopAt = { at: number; hz: number; manual?: boolean; label?: string }
export type EntryPoint = StopAt & { reason: '첫 음' | '쉼 뒤' | '대기 신호' }
export type Pause = StopAt & { from: number; to: number; exit: 'voice' | 'hand' | 'limit' | 'stop' }
export type FollowMap = {
  hop: number
  positions: number[]
  // One label per output hop. Older songs store just the position map.
  states?: number[]
  waits?: Pause[]
  silent?: boolean
  speed?: number
}
export type FollowPlan = {
  points: StopAt[]
  limit: number
  silent: boolean
  stopOnLimit?: boolean
  resumeCode?: string
}
export const waitingFor = ['대기 없이 진행', '첫 음', '첫 음과 쉼 뒤', '지정한 신호'] as const
export type Policy = (typeof waitingFor)[number]
export const modes = ['기준 속도', '추종 중', '입력 대기', '진입 대기'] as const

const reliable = (f: Frame) =>
  Number.isFinite(f.hz) && f.hz > 0 && !f.harmonic && (f.confidence ?? f.clarity) >= 0.5
const pitchDelta = (hz: number, base: number) => Math.abs(1200 * Math.log2(hz / base))

// Prefer the median voiced pitch at the start of a new phrase over a
// single consonant, breath noise, or a spurious high harmonic.
export function entryPoints(song: Song, range: Segment, marks: number[], policy: Policy): EntryPoint[] {
  if (!song.guide || policy === '대기 없이 진행') return []
  const frames = song.guide.frames,
    [a, b] = range,
    points: EntryPoint[] = []
  const requests = [...new Set(marks.filter((t) => t >= a && t < b))].sort((x, y) => x - y)
  const cues = song.lyrics?.cues ?? []
  let index = 0,
    previous = -Infinity,
    cue = -1
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    if (f.t < a || !reliable(f)) continue
    if (f.t >= b) break
    const gap = f.t - previous
    const marked = policy === '지정한 신호'
    if (marked) {
      if (index === requests.length) break
      if (f.t + 0.0001 < requests[index]) continue
    } else if (gap < 0.38) {
      previous = f.t
      continue
    }
    if (f.t - (points.at(-1)?.at ?? -Infinity) < 0.25) continue
    // Require at least 48 ms of usable guide material within 110 ms.
    const pitches: number[] = []
    let last = f.t
    for (let j = i; j < frames.length && frames[j].t < b && frames[j].t <= f.t + 0.11; j++) {
      if (marked && pitches.length && frames[j].boundary === 'start') break
      if (reliable(frames[j])) {
        pitches.push(frames[j].hz)
        last = frames[j].t
      }
    }
    if (pitches.length < 3 || last - f.t < 0.047) continue
    const hz = pitches.sort((x, y) => x - y)[Math.floor(pitches.length / 2)]
    if (pitches.filter((p) => pitchDelta(p, hz) < 110).length < pitches.length * 0.6) continue
    previous = f.t
    while (cue + 1 < cues.length && cues[cue + 1].t <= f.t) cue++
    const start = cues[cue]?.t
    const at = start >= a && f.t - start <= 0.026 && (!marked || start >= requests[index]) ? start : f.t
    if (marked) while (index < requests.length && requests[index] <= f.t + 0.001) index++
    points.push({ at, hz, reason: marked ? '대기 신호' : points.length ? '쉼 뒤' : '첫 음' })
    if (policy === '첫 음') break
  }
  return points
}

// A fresh voiced attack can release the wait. Match pitch class so that an
// octave demonstration is usable by students singing in a different register.
// Contiguous held tones from the previous phrase must first be released.
export class EntryGate {
  point: StopAt
  from: number
  private armed: boolean
  private last = -Infinity
  private first?: number
  private count = 0
  constructor(point: StopAt, from: number, previous?: Frame) {
    this.point = point
    this.from = from
    this.armed = !previous || from - previous.t > 0.38 || !this.matches(previous)
  }
  get ready() {
    return this.armed
  }
  private matches(f: Frame) {
    if (!reliable(f)) return false
    const difference = midi(f.hz) - midi(this.point.hz)
    return Math.abs(difference - 12 * Math.round(difference / 12)) <= 0.82
  }
  accept(f: Frame) {
    if (f.t < this.from - 0.04 || f.t <= this.last) return false
    if (f.t - this.last > 0.065) {
      this.first = undefined
      this.count = 0
    }
    this.last = f.t
    if (!this.matches(f)) {
      this.first = undefined
      this.count = 0
      this.armed = true
      return false
    }
    if (!this.armed) return false
    this.first ??= f.t
    this.count++
    return this.count >= 4 && f.t - this.first >= 0.064 - 1e-6
  }
}

export function validMap(m: FollowMap) {
  return (
    Number.isSafeInteger(m.hop) &&
    m.hop <= SR &&
    m.hop > 0 &&
    Array.isArray(m.positions) &&
    m.positions.length > 1 &&
    m.positions.length <= 50000 &&
    m.positions.every(
      (p, i) => Number.isFinite(p) && p >= 0 && p < 86400 && (!i || p >= m.positions[i - 1]),
    ) &&
    (m.speed == null || (Number.isFinite(m.speed) && m.speed >= 0.01 && m.speed <= 100)) &&
    (m.silent == null || typeof m.silent === 'boolean') &&
    (m.states == null ||
      (Array.isArray(m.states) &&
        m.states.length === m.positions.length - 1 &&
        m.states.every((x) => Number.isInteger(x) && x >= 0 && x < modes.length))) &&
    (m.waits == null ||
      (Array.isArray(m.waits) &&
        m.waits.length <= 1000 &&
        m.waits.every(
          (x, i) =>
            x &&
            [x.from, x.to, x.hz, x.at].every(Number.isFinite) &&
            x.from >= 0 &&
            x.to >= x.from &&
            x.to <= ((m.positions.length - 1) * m.hop) / SR + 0.001 &&
            x.at >= m.positions[0] &&
            x.at <= m.positions.at(-1)! + 0.0001 &&
            x.hz > 0 &&
            x.hz < 24000 &&
            (x.label == null || (typeof x.label === 'string' && x.label.length <= 100)) &&
            (x.manual == null || typeof x.manual === 'boolean') &&
            (!i || x.from >= m.waits![i - 1].to) &&
            ['voice', 'hand', 'limit', 'stop'].includes(x.exit),
        )))
  )
}

export function positionAt(m: FollowMap, seconds: number) {
  const q = clamp((seconds * (m.speed ?? 1) * SR) / m.hop, 0, m.positions.length - 1),
    i = Math.floor(q)
  return m.positions[i] + (q - i) * ((m.positions[i + 1] ?? m.positions[i]) - m.positions[i])
}
export function rateAt(m: FollowMap, seconds: number) {
  const hop = m.hop / SR,
    j = clamp(Math.floor((seconds * (m.speed ?? 1)) / hop), 0, m.positions.length - 2)
  return ((m.positions[j + 1] ?? m.positions[j]) - m.positions[j]) / hop
}

// Materialise only the selected few seconds. Match the clock of the saved
// take, including an imported student track that started after zero.
export function excerpt(song: Song, at: number, guide: number, backing: number, offset = 0) {
  const range: Segment = [Math.max(0, at - 1.25), Math.min(song.duration, at + 1.75)]
  const start = Math.round(range[0] * SR)
  const samples = new Float32Array(Math.max(0, Math.round(range[1] * SR) - start))
  const add = (track: Float32Array | undefined, from: number, gain: number) => {
    if (!track || !gain) return
    const base = start - Math.round(from * SR)
    for (let i = Math.max(0, -base); i < Math.min(samples.length, track.length - base); i++)
      samples[i] += track[i + base] * gain
  }
  add(song.student?.samples, song.student?.start ?? 0, 1)
  add(song.guide?.samples, song.guide?.start ?? 0, guide)
  add(song.backing, offset, backing)
  let peak = 1
  for (const x of samples) peak = Math.max(peak, Math.abs(x))
  for (let i = 0; i < samples.length; i++)
    samples[i] *= Math.min(1, i / 160, (samples.length - i - 1) / 160) / peak
  return { samples, range }
}
export function rememberWaits(text: string | undefined, range: Segment) {
  if (!text) return
  try {
    const data = JSON.parse(text) as { points: [number, number, boolean][]; limit: number; silent: boolean }
    if (
      !Number.isInteger(data.limit) ||
      data.limit < 1 ||
      data.limit > 8 ||
      typeof data.silent !== 'boolean' ||
      !Array.isArray(data.points) ||
      data.points.length > 1000
    )
      return
    const points = data.points.filter(
      ([t, k, m]) =>
        Number.isFinite(t) &&
        t >= range[0] &&
        t < range[1] &&
        Number.isInteger(k) &&
        k >= 0 &&
        k < 4 &&
        typeof m === 'boolean',
    )
    if (points.length) return { ...data, points }
  } catch {
    /* Incomplete entries have no reusable plan. */
  }
}
