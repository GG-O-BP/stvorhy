import { Correlation } from '../audio/correlation.ts'
import { percentile } from './analysis.ts'

// A shared waveform can appear with a different gain, sign and delay.
// Use a stricter test to quote a time difference than to withhold an interval.
export class PairCheck {
  private corr: Correlation
  private limit: number
  private ms: number
  private clear = 0
  private held = false

  constructor(length: number, rate: number) {
    this.corr = new Correlation(length, length)
    this.ms = rate / 1000
    this.limit = Math.min(Math.floor(length * 0.45), Math.floor(35 * this.ms))
  }

  inspect(a: Float32Array, b: Float32Array, gate: number, difference: number) {
    const c = this.corr,
      bound = this.limit
    c.compute(a, b)
    const floor = 10 ** ((gate - 6) / 10)
    let peak = 0,
      at = 0
    for (let i = -bound; i <= bound; i++) {
      const f = Math.abs(c.fit(i, floor))
      if (f > peak) {
        peak = f
        at = i
      }
    }
    // Short hysteresis prevents brief, spurious interval readings at note edges.
    if (peak >= 0.985 || (peak >= 0.9 && Math.abs(difference) >= 10)) {
      this.clear = 0
      this.held = true
    } else if (++this.clear >= 3) this.held = false

    let lag: number | undefined
    if (peak > 0.62 && Math.abs(at) < bound) {
      let rival = 0
      for (let i = -bound; i <= bound; i++) {
        if (Math.abs(i - at) > 1.5 * this.ms) rival = Math.max(rival, Math.abs(c.fit(i, floor)))
      }
      // A held vowel or a sine can recur every period. Do not infer clock
      // disagreement from one of several equivalent correlation peaks.
      if (rival < peak * 0.84) {
        const l = Math.abs(c.fit(at - 1, floor)),
          r = Math.abs(c.fit(at + 1, floor))
        const offset = (r - l) / (2 * (2 * peak - l - r) || 1)
        lag = (at + offset) / this.ms
      }
    }
    return { held: this.held, lag }
  }
}

export type Alignment = {
  count: number
  span: number
  lag?: number
  change?: number
  unstable?: boolean
}

// Repeated broadband sounds from the same position. Use the median pairwise
// slope to tolerate occasional rendering jitter. No audio or IDs are retained.
export class RelativeTiming {
  private points: { t: number; lag: number }[] = []
  readout: Alignment = { count: 0, span: 0 }

  add(t: number, lag?: number) {
    const rows = this.points
    if (lag == null || !Number.isFinite(lag) || t - (rows.at(-1)?.t ?? -1) < 0.25) return this.readout
    rows.push({ t, lag })
    if (rows.length > 120) rows.shift()
    const span = t - rows[0].t
    const report: Alignment = { count: rows.length, span, lag: percentile(rows.slice(-5).map((r) => r.lag)) }
    if (span >= 5 && rows.length >= 6) {
      const slopes: number[] = []
      for (const a of rows)
        for (const b of rows) if (b.t - a.t >= span / 3) slopes.push((b.lag - a.lag) / (b.t - a.t))
      const slope = percentile(slopes)
      const residuals = rows.map((row) => row.lag - slope * (row.t - rows[0].t))
      const offset = percentile(residuals)
      if (
        percentile(
          residuals.map((r) => Math.abs(r - offset)),
          0.75,
        ) > 0.6
      )
        report.unstable = true
      else report.change = slope * span
    }
    return (this.readout = report)
  }
}
