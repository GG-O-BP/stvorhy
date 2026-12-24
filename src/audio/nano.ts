// NanoMaestro's 64-position bars have 16 ticks per beat. Constrain logits
// before sampling so malformed chord sequences cannot stall the audio clock.
export type PianoNote = { tick: number; pitch: number; duration: number; velocity: number }
export type Chord = { notes: PianoNote[]; next: number }
// Free piano has no prerecorded guide. Keep the singer's clock running
// and preserve each onset's subdivision of the metronome beat. A single
// scheduler stall may add a rest, never a burst of overdue notes.
export class PianoClock {
  private origin?: number
  private resumed = -Infinity
  next = 0

  place(now: number, anchor: number, beat: number, tick: number, next: number) {
    this.origin ??= now <= anchor + 0.005 ? anchor : anchor + Math.ceil((now + 0.04 - anchor) / beat) * beat
    const unit = beat / 16
    let when = this.origin + tick * unit
    if (when < now - 0.18) {
      // Stop on a full bar of lag or another underrun in the same four
      // beats. Only the accompaniment is stopped, never the input.
      if (now - when >= 4 * beat || now - this.resumed < 4 * beat) return
      this.origin += Math.ceil((now + 0.04 - when) / beat) * beat
      this.resumed = now
      when = this.origin + tick * unit
    }
    this.next = this.origin + next * unit
    return Math.max(now + 0.005, when)
  }
}

type Token = { id: number; kind: string; value: number }

const limit = 32
const intervals = [0, 3, 4, 5, 7, 8, 9]

export class NanoScore {
  private size: number
  private positions: Token[]
  private velocities: Token[]
  private durations: Token[]
  private notesOrEnd: Token[]
  private best: Token[] = []
  private scores = new Float64Array(limit)
  private weights = new Float64Array(limit)
  private tick = 0
  private notes: PianoNote[] = []
  private pitch = 0
  private duration = 0
  private bar = false

  constructor(vocab: Record<string, number>) {
    const tokens = Object.entries(vocab).map(([name, id]) => {
      const [kind, value] = name.split('_')
      return { kind, value: Number(value), id }
    })
    this.size = tokens.length
    this.positions = tokens.filter((t) => t.kind === 'POS')
    this.velocities = tokens.filter((t) => t.kind === 'VEL')
    this.durations = tokens.filter((t) => t.kind === 'DUR')
    this.notesOrEnd = tokens.filter((t) => t.kind === 'NOTE' || t.kind === 'POS' || t.kind === 'BAR')
  }

  sample(logits: Float32Array, vocal?: number) {
    if (logits.length !== this.size) throw Error('Mismatched NanoMaestro vocabulary')
    const tokens = this.bar
      ? this.positions
      : this.duration
        ? this.velocities
        : this.pitch
          ? this.durations
          : this.notesOrEnd
    const { best, scores, weights } = this
    let count = 0
    for (const token of tokens) {
      let score = logits[token.id]
      if (token.kind === 'NOTE') {
        if (this.notes.length >= 5 || this.notes.some((note) => note.pitch === token.value)) continue
        // A measured pitch is a soft preference, never a target or an extra note.
        if (vocal != null && intervals.includes(Math.abs(token.value - Math.round(vocal)) % 12)) score += 0.9
      } else if (
        tokens === this.notesOrEnd &&
        (!this.notes.length || (token.kind === 'POS' && !(token.value > this.tick % 64)))
      )
        continue
      if (!Number.isFinite(score) || (count === limit && score <= scores[limit - 1])) continue
      // Stable top-k, retaining vocabulary order on ties. Keep the scratch
      // space for the next recurrent step instead of sorting all candidates.
      let j = Math.min(count, limit - 1)
      while (j && scores[j - 1] < score) {
        scores[j] = scores[j - 1]
        best[j] = best[j - 1]
        j--
      }
      scores[j] = score
      best[j] = token
      if (count < limit) count++
    }
    if (!count) throw Error('Invalid NanoMaestro logits')
    let total = 0
    for (let i = 0; i < count; i++) {
      weights[i] = Math.exp((scores[i] - scores[0]) / 0.9)
      total += weights[i]
    }
    let point = Math.random() * total
    for (let i = 0; i < count; i++) if ((point -= weights[i]) <= 0) return best[i]
    return best[0]
  }

  accept({ kind, value }: Token): Chord | undefined {
    if (kind === 'NOTE') this.pitch = value
    if (kind === 'DUR') this.duration = value
    if (kind === 'VEL') {
      this.notes.push({ tick: this.tick, pitch: this.pitch, duration: this.duration, velocity: value })
      this.pitch = this.duration = 0
    }
    if (kind === 'BAR') this.bar = true
    if (kind === 'POS') {
      this.tick += (this.bar ? 64 : 0) + value - (this.tick % 64)
      const notes = this.notes
      this.notes = []
      this.bar = false
      return { notes, next: this.tick }
    }
  }
}
