import { at, clamp, midi, SR, step, type Frame, type Segment, type Song } from '../audio/core.ts'

import { EntryGate, modes, positionAt, type FollowPlan, type Pause } from './followMap.ts'

// Causal local alignment. Scores are retained only near the position already heard.
// A held note matches a whole interval. Do not use its right edge as a beat.
const grid = 0.032
const band = 22
export class Follower {
  rate = 1
  state: '기준 속도' | '추종 중' | '입력 대기' = '기준 속도'
  private ref: number[]
  private cost = new Map<number, number>()
  private last = -1
  private observed = -1
  private active = 0
  private origin: number
  private momentum = 1
  private variance = 0.018
  private onset?: [number, number]
  private readonly score: boolean
  constructor(track: Frame[], range: Segment, reference: 'audio' | 'score' = 'audio') {
    this.score = reference === 'score'
    this.origin = range[0]
    this.ref = Array.from({ length: Math.ceil((range[1] - range[0]) / grid) }, (_, i) => {
      const f = at(track, range[0] + i * grid)
      return f?.hz && (f.confidence ?? 1) >= 0.35 ? midi(f.hz) : 0
    })
  }
  listen(f: Frame, heard: number) {
    const t = Math.round(f.t / grid)
    if (t <= this.last) return
    const elapsed = t - this.last
    this.last = t
    const center = Math.round((heard - this.origin) / grid)
    if (!f.hz || (f.confidence ?? 1) < 0.42 || (f.confidence == null && f.clarity < 0.42)) {
      this.idle(f.t)
      return
    }
    const n = midi(f.hz)
    const prev = this.cost,
      next = new Map<number, number>()
    const delta = t - this.observed
    // Outer-product HMM repeat/skip transition (Nakamura et al., 2016).
    // Factor departure and arrival so the Viterbi step is linear in states.
    // Only consider the audible band: never seek or jump the playback clock.
    let leave = Infinity
    if (delta <= 10)
      for (const [j, cost] of prev) {
        const edge = this.ref[j] !== this.ref[j + 1]
        leave = Math.min(leave, cost + (edge ? 0 : 0.48))
      }
    let best = Infinity,
      pos = center
    const distance = (x: number) => Math.abs(x - n - Math.round((x - n) / 12) * 12)
    for (let i = Math.max(0, center - band); i <= Math.min(this.ref.length - 1, center + band); i++) {
      const x = this.ref[i],
        d = x ? Math.min(2.4, distance(x)) : 2.6
      const slope =
        delta > 10
          ? Infinity
          : Math.min(
              prev.get(i - delta) ?? Infinity,
              (prev.get(i - delta + 1) ?? Infinity) + 0.28,
              (prev.get(i - delta - 1) ?? Infinity) + 0.28,
            )
      const value =
        Math.min(
          2.7 + 0.19 * Math.abs(i - center),
          slope * 0.97,
          leave + 2.35 + (this.ref[i] !== this.ref[i - 1] ? 0 : 0.48) + 0.12 * Math.abs(i - center),
        ) +
        Math.max(0, d - 0.33) +
        0.005 * Math.abs(i - center)
      next.set(i, value)
      if (value < best) {
        best = value
        pos = i
      }
    }
    if (!Number.isFinite(best)) return
    for (const [i, v] of next) next.set(i, v - best)
    this.cost = next
    this.observed = t
    if (!this.ref[pos] || distance(this.ref[pos]) > 0.95 || best > 3.3) {
      this.idle(f.t)
      return
    }
    this.active = f.t
    // Observe local tempo from two different note boundaries. During a
    // sustained vowel the reference contains no fresh timing information.
    let edge = pos
    while (edge > 0 && pos - edge < 9 && Math.abs(this.ref[edge - 1] - this.ref[pos]) < 0.85) edge--
    if (edge <= 0 || pos - edge >= 9) {
      // A notated pitch is constant between entries. Let the transient phase
      // correction expire, retaining the estimated tempo of the last attacks.
      // A sung reference can still carry timing in the contour of a vowel.
      if (this.score) this.rate += 0.1 * clamp(this.momentum - this.rate, -0.05, 0.05)
      return
    }
    let previous = edge - 1
    while (previous > 0 && !this.ref[previous] && edge - previous < 6) previous--
    const leap = this.score && this.ref[previous] ? Math.abs(this.ref[edge] - this.ref[previous]) : 0
    // A minor third or larger separates the two pitches even with a wide
    // vibrato. In that case the arrival of the new vowel gives a timing
    // cue independent of the nearest point inside the notated note.
    const attack = leap >= 3
    const instant = attack ? f.t : f.t - (pos - edge) * grid
    if (!this.onset || edge - this.onset[1] > 3) {
      if (this.onset && instant - this.onset[0] > 0.18 && instant - this.onset[0] < 2.4) {
        const ratio = ((edge - this.onset[1]) * grid) / (instant - this.onset[0])
        if (ratio > 0.5 && ratio < 1.65) {
          // Kalman update on the interval, with larger observation noise for
          // uncertain attacks. Short inter-onset intervals carry less weight.
          const span = instant - this.onset[0],
            prior = this.variance + 0.002
          const noise = 0.0025 + 0.007 * (1 - clamp(f.confidence ?? f.clarity, 0, 1))
          const gain = (prior * span) / (span * span * prior + noise)
          this.momentum = clamp(this.momentum + gain * span * (ratio - this.momentum), 0.72, 1.28)
          this.variance = prior * (1 - gain * span)
        }
      }
      this.onset = [instant, edge]
    }
    this.state = '추종 중'
    const phase =
      attack && edge === this.onset[1]
        ? edge - center + ((f.t - this.onset[0]) * this.momentum) / grid
        : pos - center
    const goal = clamp(this.momentum + 1.14 * phase * grid, 0.72, 1.28)
    this.rate += clamp(goal - this.rate, -0.03 * elapsed, 0.03 * elapsed) * 0.52
    this.rate = clamp(this.rate, 0.72, 1.28)
  }
  resume(t: number) {
    this.cost.clear()
    this.observed = -1
    this.last = Math.round(t / grid)
    this.active = t
    this.variance = 0.018
    this.onset = undefined
    this.rate = this.momentum
    this.state = '기준 속도'
  }
  idle(now: number) {
    if (now - this.active < 0.46) return
    this.state = '입력 대기'
    this.onset = undefined
    this.variance = 0.018
    this.momentum += 0.055 * (1 - this.momentum)
    this.rate += 0.055 * (1 - this.rate)
    this.cost.clear()
  }
}

// One joint WSOLA search for both channels preserves their relative delay.
// The hop length stays fixed in output samples regardless of the singer's tempo.
const hop = 1024,
  overlap = 512,
  radius = 320
const fade = Float32Array.from({ length: overlap }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / overlap))
type Channel = {
  input: Float32Array
  output: Float32Array
  offset: number
  key: 'guide' | 'backing' | 'reverb' | 'bgv' | 'duet'
}
function bestStart(channels: Pick<Channel, 'input' | 'offset'>[], expected: number, preceding: number) {
  if (expected === preceding) return expected
  let best = expected,
    maximum = -Infinity
  function inspect(x: number, stride: number) {
    let power = 0,
      prior = 0,
      dot = 0
    for (const c of channels) {
      for (let i = 0; i < overlap; i += stride) {
        const a = c.input[preceding - c.offset + i] ?? 0,
          b = c.input[x - c.offset + i] ?? 0
        prior += a * a
        dot += a * b
        power += b * b
      }
    }
    const similarity = dot / Math.sqrt(1e-16 + power * prior) - 0.055 * ((x - expected) / radius) ** 2
    if (similarity > maximum) {
      best = x
      maximum = similarity
    }
  }
  for (let x = expected - radius; x <= expected + radius; x += 8) inspect(x, 8)
  const peak = best
  maximum = -Infinity
  for (let x = peak - 7; x <= peak + 7; x++) inspect(x, 2)
  return best
}
export class Accompanist {
  source: Song
  song: Song
  follower: Follower
  path: number[]
  channels: Channel[] = []
  end: number
  framesRead = 0
  finished = false
  private lastStart = 0
  private visualIndex = 0
  private frozen = 0
  private plan: FollowPlan
  private waits: Pause[] = []
  private states: number[] = []
  private nextPoint = 0
  private waitingHops = 0
  private wasSilent = false
  private exit?: Pause['exit']
  gate?: EntryGate
  fixed = false
  get resumeCode() {
    return this.plan.resumeCode
  }
  toggleTracking() {
    this.fixed = !this.fixed
    this.follower.resume(this.head / SR)
    if (this.fixed) this.follower.rate = 1
  }
  get silent() {
    return this.plan.silent
  }
  get waitRemaining() {
    if (!this.gate) return 0
    return Math.ceil(Math.min(this.plan.limit + this.gate.from - this.head / SR, (this.allowance * hop) / SR))
  }
  continue() {
    if (this.gate) this.exit = 'hand'
  }
  private get allowance() {
    return Math.floor((60 * SR) / hop) - this.waitingHops
  }
  private waitOrResume() {
    const point = this.plan.points[this.nextPoint]
    if (!point || point.at > this.position + 1e-8) return false
    if (!this.gate) {
      if (this.allowance <= 0 && !this.plan.stopOnLimit) {
        this.nextPoint = this.plan.points.length
        return false
      }
      this.gate = new EntryGate(point, this.head / SR, this.song.student?.frames[this.framesRead - 1])
      this.exit = undefined
    }
    const gate = this.gate
    if (!this.exit && this.allowance > 0 && this.head / SR - gate.from + hop / SR <= this.plan.limit) {
      this.states.push(3)
      this.path.push(this.position)
      this.waitingHops++
      this.wasSilent = true
      return true
    }
    this.waits.push({
      at: point.at,
      hz: point.hz,
      ...(point.label ? { label: point.label, manual: !!point.manual } : {}),
      from: gate.from,
      to: this.head / SR,
      exit: this.exit ?? 'limit',
    })
    if (!this.exit && this.plan.stopOnLimit) this.finished = true
    this.nextPoint++
    this.follower.resume(this.head / SR)
    if (this.fixed) this.follower.rate = 1
    this.gate = undefined
    this.exit = undefined
    return this.finished
  }
  private lyrics?: Song['lyrics']
  constructor(
    source: Song,
    range: Segment,
    offset = 0,
    plan: FollowPlan = { points: [], limit: 4, silent: false },
  ) {
    const [a, b] = range
    if (!source.guide || !source.guide.frames.some((f) => f.hz && f.t >= a && f.t < b))
      throw Error('음높이가 있는 가이드가 필요합니다.')
    if (b - a < 1 || b - a > 180) throw Error('1초에서 3분 사이의 연습 구간을 지정하세요.')
    if (!Number.isFinite(plan.limit) || plan.limit < 1 || plan.limit > 8)
      throw Error('한 번에 1~8초까지 기다릴 수 있습니다.')
    const points = plan.points
      .filter((p) => p.at >= a && p.at < b && p.hz > 0 && Number.isFinite(p.hz))
      .sort((x, y) => x.at - y.at)
      .filter((p, i, sorted) => !i || p.at - sorted[i - 1].at > 0.05)
    this.plan = { ...plan, points }
    this.source = source
    this.follower = new Follower(
      source.guide.frames,
      range,
      source.sheet || source.kind === '건반 음형' ? 'score' : 'audio',
    )
    this.path = [a]
    this.end = b
    const size =
      Math.ceil(((b - a) / 0.72 + Math.min(60, points.length * plan.limit)) * SR) + (points.length + 1) * hop
    const samples = new Float32Array(size)
    this.song = {
      kind: '가창 추종',
      name: source.name + ' · 추종',
      duration: b - a,
      guide: { frames: [], start: 0, samples },
      bedName: source.bedName,
    }
    this.channels.push({
      input: source.guide.samples,
      offset: Math.round(source.guide.start * SR),
      output: samples,
      key: 'guide',
    })
    if (source.duet) {
      this.song.duet = { frames: [], start: 0, samples: new Float32Array(size) }
      this.channels.push({
        input: source.duet.samples,
        offset: Math.round(source.duet.start * SR),
        output: this.song.duet.samples,
        key: 'duet',
      })
    }
    if (source.bgv) {
      this.song.bgv = new Float32Array(size)
      this.channels.push({
        input: source.bgv,
        offset: Math.round(source.guide.start * SR),
        output: this.song.bgv,
        key: 'bgv',
      })
    }
    if (source.wetGuide) {
      this.song.wetGuide = new Float32Array(size)
      this.channels.push({
        input: source.wetGuide,
        offset: Math.round(source.guide.start * SR),
        output: this.song.wetGuide,
        key: 'reverb',
      })
    }
    if (source.backing) {
      this.song.backing = new Float32Array(size)
      this.channels.push({
        input: source.backing,
        offset: Math.round(offset * SR),
        output: this.song.backing,
        key: 'backing',
      })
    }
    if (source.lyrics)
      this.lyrics = {
        language: source.lyrics.language,
        cues: source.lyrics.cues.filter((x) => x.t >= a && x.t < b),
      }
    this.project()
  }
  get head() {
    return (this.path.length - 1) * hop
  }
  get position() {
    return this.path.at(-1)!
  }
  sourceAt(seconds: number) {
    return positionAt({ positions: this.path, hop }, seconds)
  }
  timeAt(t: number) {
    if (t >= this.position) return this.head / SR + (t - this.position) / this.follower.rate
    let lo = 0,
      hi = this.path.length - 1
    while (hi > lo + 1) {
      const mid = (hi + lo) >> 1
      if (this.path[mid] <= t) lo = mid
      else hi = mid
    }
    return ((lo + clamp((t - this.path[lo]) / (this.path[hi] - this.path[lo]), 0, 1)) * hop) / SR
  }
  private project() {
    const frames = this.source.guide!.frames,
      to = this.song.guide!.frames
    while (this.visualIndex < frames.length && frames[this.visualIndex].t < this.path[0]) this.visualIndex++
    // Only rewrite the projected portion. Frames the singer already heard
    // never move, including on a late arrival of a refined neural estimate.
    to.length = this.frozen
    if (this.song.duet) this.song.duet.frames.length = this.frozen
    let i = this.visualIndex
    for (; i < frames.length && frames[i].t < this.end; i++) {
      const f = frames[i],
        t = this.timeAt(f.t)
      if (t > this.head / SR + 15) break
      to.push({ ...f, t })
      if (this.song.duet) this.song.duet.frames.push({ ...this.source.duet!.frames[i], t })
      if (f.t < this.position) {
        this.visualIndex = i + 1
        this.frozen = to.length
      }
    }
    if (this.lyrics)
      this.song.lyrics = {
        language: this.lyrics.language,
        cues: this.lyrics.cues.map((v) => ({
          ...v,
          t: this.timeAt(v.t),
          alignment: undefined,
          coda: v.coda == null ? undefined : this.timeAt(v.coda),
          vowel: v.vowel == null ? undefined : this.timeAt(v.vowel),
          consonant: v.consonant == null ? undefined : this.timeAt(v.consonant),
        })),
      }
    this.song.duration = this.timeAt(this.end)
  }
  render(until: number) {
    const frames = this.song.student?.frames ?? []
    while (this.framesRead < frames.length) {
      const f = frames[this.framesRead++]
      if (this.gate) {
        if (!this.gate.point.manual && !this.exit && f.t >= until - 0.65 && this.gate.accept(f))
          this.exit = 'voice'
      } else if (!this.fixed) this.follower.listen(f, this.sourceAt(f.t))
    }
    if (!this.gate && !this.fixed) this.follower.idle(until - 0.25)
    const from = this.head
    while (!this.finished && this.head < until * SR) {
      if (this.waitOrResume()) continue
      const point = this.allowance > 0 || this.plan.stopOnLimit ? this.plan.points[this.nextPoint] : undefined
      const advance = this.position + (hop / SR) * this.follower.rate
      const expected = Math.round(this.position * SR),
        prior = this.lastStart + hop,
        head = this.head
      const joining = !!head && !this.wasSilent
      const start = joining ? bestStart(this.channels, expected, prior) : expected
      const cut = point ? Math.round(point.at * SR) : Infinity
      for (const c of this.channels) {
        const a = start - c.offset,
          b = prior - c.offset
        for (let j = 0; j < hop; j++) {
          // Clamp each WSOLA leg before mixing, so no samples from the
          // next attack leak into the rest, including a delayed backing.
          const x = (c.input[a + j] ?? 0) * clamp((cut - start - j) / 320, 0, 1)
          const y =
            joining && j < overlap
              ? x * fade[j] + (c.input[b + j] ?? 0) * (1 - fade[j]) * clamp((cut - prior - j) / 320, 0, 1)
              : x
          c.output[head + j] = this.wasSilent ? y * Math.min(1, j / 128) : y
        }
      }
      this.lastStart = start
      this.wasSilent = false
      this.states.push(modes.indexOf(this.follower.state))
      this.path.push(point ? Math.min(advance, point.at) : advance)
      if (this.position >= this.end) this.finished = true
    }
    if (from !== this.head) this.project()
    if (this.finished && this.position < this.end && this.plan.stopOnLimit)
      this.song.duration = this.head / SR
    return from
  }
  seal(seconds: number) {
    const song = this.song
    song.duration = Math.min(seconds, song.duration, this.head / SR)
    const count = Math.round(song.duration * SR)
    song.duration = count / SR
    if (song.duet) song.duet.samples = song.duet.samples.slice(0, count)
    song.guide!.samples = song.guide!.samples.slice(0, count)
    song.wetGuide = song.wetGuide?.slice(0, count)
    song.bgv = song.bgv?.slice(0, count)
    // Downstream pitch editing assumes a constant frame period. Sample
    // the projected guide on the recording clock. A held cursor is silence,
    // never a sustained target or a string of interpolated notes.
    for (const vocal of [song.guide, song.duet]) {
      if (!vocal) continue
      const projected = vocal.frames
      vocal.frames = Array.from({ length: Math.ceil(song.duration / step) }, (_, i) => {
        const t = i * step
        const reference = at(projected, t)
        if (this.states[Math.floor((t * SR) / hop)] !== 3 && reference && Math.abs(t - reference.t) < step)
          return { ...reference, t }
        return { t, hz: 0, confidence: 0, clarity: 0, level: -120, peak: -120, center: 0, air: 0, ring: 0 }
      })
    }
    song.backing = song.backing?.slice(0, count)
    if (song.lyrics) song.lyrics.cues = song.lyrics.cues.filter((c) => c.t < song.duration)
    const waits = [...this.waits]
    if (this.gate)
      waits.push({
        at: this.gate.point.at,
        hz: this.gate.point.hz,
        ...(this.gate.point.label ? { label: this.gate.point.label, manual: !!this.gate.point.manual } : {}),
        from: this.gate.from,
        to: this.head / SR,
        exit: 'stop',
      })
    const steps = Math.ceil(count / hop)
    song.follow = {
      hop,
      positions: this.path.slice(0, steps + 1),
      states: this.states.slice(0, steps),
      silent: this.plan.silent,
      waits: waits
        .filter((w) => w.from < song.duration)
        .map((w) => (w.to <= song.duration ? w : { ...w, to: song.duration, exit: 'stop' })),
    }
  }
}

// A bounded lookahead for teacher-controlled playback. One WSOLA decision
// addresses all channels, even when the melody fader is down.
export type Direction = { at: number; rate: number; pause: boolean; guide: number }
export class Conductor {
  commands: Direction[] = []
  replay?: Direction[]
  cursor = 0
  level = 0
  steer(level: number) {
    if (this.replay) return
    const recent = this.commands.at(-1)
    if (recent && recent.pause === this.paused && recent.rate === this.rate && recent.guide === level) return
    this.commands.push({ at: this.head, rate: this.rate, pause: this.paused, guide: level })
  }
  take() {
    const last = this.commands.at(-1)
    return last?.pause ? [...this.commands, { ...last, at: this.head, pause: false }] : [...this.commands]
  }
  path: number[]
  channels: {
    key: 'guide' | 'backing' | 'student' | 'reverb' | 'bgv' | 'duet'
    input: Float32Array
    offset: number
    output: Float32Array
  }[] = []
  previous?: number
  rate = 1
  paused = false
  end: number
  passage: number
  constructor(song: Song, offset: number, range: Segment) {
    this.end = range[1]
    this.passage = range[0]
    this.path = [range[0]]
    for (const key of ['guide', 'duet', 'reverb', 'bgv', 'backing', 'student'] as const) {
      const content =
        key === 'backing'
          ? { samples: song.backing, start: offset }
          : key === 'reverb' || key === 'bgv'
            ? { samples: key === 'reverb' ? song.wetGuide : song.bgv, start: song.guide?.start ?? 0 }
            : song[key]
      if (content?.samples)
        this.channels.push({
          key,
          input: content.samples,
          offset: Math.round(content.start * SR),
          output: new Float32Array(0),
        })
    }
  }
  get head() {
    return (this.path.length - 1) * hop
  }
  at(t: number) {
    const n = clamp((t * SR) / hop, 0, this.path.length - 1),
      i = Math.floor(n)
    return this.path[i] + (n - i) * ((this.path[i + 1] ?? this.path[i]) - this.path[i])
  }
  render(until: number) {
    const from = this.head
    if (this.passage >= this.end || from >= until * SR) return from
    const len = Math.ceil((until * SR - from) / hop) * hop
    for (const c of this.channels) c.output = new Float32Array(len)
    while (this.head < until * SR && this.passage < this.end) {
      if (this.replay)
        while (this.cursor < this.replay.length && this.replay[this.cursor].at <= this.head) {
          const event = this.replay[this.cursor++]
          this.paused = event.pause
          this.rate = event.rate
          this.level = event.guide
        }
      const expected = Math.round(this.passage * SR)
      const prior = this.previous == null ? expected : this.previous + hop
      const start = bestStart(this.channels, expected, prior)
      for (const c of this.channels) {
        for (let j = 0; j < hop; j++) {
          const sample = c.input[start - c.offset + j] ?? 0
          const x = j < overlap ? fade[j] : 1
          c.output[this.head - from + j] =
            ((this.replay && (c.key === 'guide' || c.key === 'reverb') ? this.level : 1) *
              (sample * x + (c.input[prior - c.offset + j] ?? 0) * (1 - x)) *
              clamp(((this.end - this.passage) * SR) / this.rate - j, 0, 180)) /
            180
        }
      }
      this.previous = start
      if (!this.paused) this.passage += (hop / SR) * this.rate
      this.path.push(this.passage)
    }
    return from
  }
}
