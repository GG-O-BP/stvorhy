import { SR, step, at, midi, type Frame, type Segment, type Track } from '../../audio/core.ts'
import { frame, PitchState } from '../../audio/dsp.ts'
import { spectrum } from '../../audio/fft.ts'
import type { Summary } from '../../history.ts'
import { selectedFrames, voiced, corrected, type Edit } from '../analysis.ts'
import { columns, csv } from './instruments.ts'

export type Reference = { t: number; hz?: number }
export type Counts = {
  sung: number
  quiet: number
  hit: number
  missing: number
  falseVoiced: number
  octave: number
  other: number
  unknown: number
}
export function matchPitch(goal: number, detected: number) {
  const cents = 1200 * Math.log2(detected / goal)
  const octave = Math.abs(Math.abs(cents) - 1200) <= 50
  const same = Math.abs(cents) <= 50
  const chroma = Math.abs(cents - 1200 * Math.round(cents / 1200)) <= 50
  return { octave, same, chroma, cents }
}
// Each annotation has the same weight. Blank = unlabelled, zero = verified unvoiced.
// Never extend a reliable detection across an analysis gap.
export function benchmark(ref: Reference[], frames: Frame[], allowed = step * 0.61): Counts {
  const score: Counts = {
    sung: 0,
    quiet: 0,
    hit: 0,
    missing: 0,
    falseVoiced: 0,
    octave: 0,
    other: 0,
    unknown: 0,
  }
  for (const { t, hz } of ref) {
    if (hz == null || hz < 0 || !Number.isFinite(hz)) {
      score.unknown++
      continue
    }
    const f = at(frames, t)
    const value = f && Math.abs(f.t - t) <= allowed && voiced(f) ? f.hz : 0
    if (hz === 0) {
      score.quiet++
      if (value) score.falseVoiced++
      continue
    }
    score.sung++
    if (!value) score.missing++
    else {
      const m = matchPitch(hz, value)
      if (m.same) score.hit++
      else if (m.octave) score.octave++
      else score.other++
    }
  }
  return score
}
export function references(text: string) {
  const [header, ...rows] = text
    .replace(/^\ufeff/, '')
    .split(/\r\n?|\n/)
    .filter((line) => !!line.trim())
  if (!header) throw Error('time_s,hz')
  const sep = header.includes('\t') ? '\t' : ','
  if (
    !/^(?:time_s|t|time),(?:hz|f0_hz)$/i.test(columns(header, sep).join(',')) ||
    !rows.length ||
    rows.length > 500000
  )
    throw Error('time_s,hz')
  let latest = -Infinity
  return rows.map((row) => {
    const [t, h, ...extra] = columns(row, sep)
    if (
      !t ||
      h == null ||
      extra.length ||
      !Number.isFinite(+t) ||
      +t <= latest ||
      !Number.isFinite(+h) ||
      +h < 0
    )
      throw Error('time_s,hz')
    latest = +t
    return { t: +t, hz: h === '' ? undefined : +h }
  })
}
export function analyzePcm(x: Float32Array, gate = -55, rate = SR) {
  const state = new PitchState()
  return Array.from({ length: Math.floor(x.length / (rate * step)) }, (_, i) =>
    frame(x, rate, Math.round(i * step * rate), i * step, gate, state),
  )
}
export function probes() {
  const rate = 16000
  return ['quiet', 'steady', 'octave', 'decay', 'fast', 'bleed'].map((name, i) => {
    const hz = (t: number) =>
      i === 0 ? 0 : i === 4 ? [220, 330, 294, 440, 246, 392][Math.floor(t * 10) % 6] : 220
    let phase = 0
    const data = Float32Array.from({ length: rate }, (_, j) => {
      const t = j / rate
      phase += (2 * Math.PI * hz(t)) / rate
      const amp = i === 3 ? 0.25 * Math.pow(0.001, t) : 0.16
      const voice =
        amp *
        ((i === 2 ? 0.04 : 1) * Math.sin(phase) +
          0.5 * Math.sin(2 * phase) +
          0.17 * Math.sin((i === 2 ? 4 : 3) * phase))
      const bed = i === 5 ? 0.2 * Math.sin(2 * Math.PI * 330 * t) + 0.13 * Math.sin(2 * Math.PI * 660 * t) : 0
      return voice + bed
    })
    const frames = analyzePcm(data, -55, rate)
    const ref = frames.map((f) => ({ t: f.t, hz: hz(f.t) }))
    return { name, counts: benchmark(ref, frames) }
  })
}
export function octaveCandidates(voice: Track, guide: Track | undefined, r: Segment) {
  const out = [] as { range: Segment; f: Frame; guideHz?: number }[]
  for (const f of selectedFrames(voice.frames, r)) {
    if (!(f.hz > 0)) continue
    const g = at(guide?.frames, f.t)
    const hz = g && g.hz > 0 && Math.abs(g.t - f.t) < 0.026 ? g.hz : undefined
    if (!(
      (hz && matchPitch(hz, f.hz).octave) ||
      f.harmonic ||
      (f.alternatePeriod?.hz && matchPitch(f.hz, f.alternatePeriod.hz).octave)
    ))
      continue
    const last = out.at(-1)
    if (last && f.t - last.range[1] < step && Math.abs(midi(f.hz) - midi(last.f.hz)) < 1)
      last.range[1] = Math.min(r[1], f.t + step)
    else out.push({ range: [f.t, Math.min(r[1], f.t + step)], f, guideHz: hz })
  }
  return out
}
export function bins(track: Track, time: number, n = 8192, max = 3500) {
  const db = spectrum(track.samples, Math.round((time - track.start) * SR), n)
  return Array.from(db.subarray(0, Math.min(db.length, Math.ceil((max * n) / SR))), (y, i) => ({
    t: (i * SR) / n,
    y,
  }))
}
export function pitchCsv(track: Track, r: Segment, edits: Edit[], tuning = 440, gate?: number) {
  const adjusted = corrected(track.frames, edits, false, tuning)
  const fs = selectedFrames(track.frames, r)
  const after = selectedFrames(adjusted, r)
  const rows: unknown[][] = [
    [
      'selection_start_s',
      'selection_end_s',
      'track_start_s',
      'time_s',
      'time_in_selection_s',
      'sample_index',
      'engine',
      'original_hz',
      'candidate_hz',
      'voiced_candidate',
      'confidence_native',
      'clarity',
      'reviewed_hz',
      'level_dbfs',
      'reason',
      'edit_history',
      'until_s',
      'sample_rate_hz',
      'original_engine',
      'original_time_s',
      'original_confidence_native',
      'gate_dbfs',
      'tuning_a4_hz',
      'harmonic_candidate_hz',
      'alternate_hz',
      'leak',
      'clip',
    ],
  ]
  const head = (t: number) => [
    r[0],
    r[1],
    track.start,
    t,
    t - r[0],
    t >= track.start && t < track.start + track.samples.length / SR ? Math.round((t - track.start) * SR) : '',
    track.engine ?? '',
  ]
  const gap = (t: number, end: number) => {
    if (end - t > step * 0.8)
      rows.push([
        ...head(t),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'gap',
        '',
        end,
        SR,
        '',
        '',
        '',
        gate ?? '',
        tuning,
        '',
        '',
        '',
        '',
      ])
  }
  let cursor = r[0]
  fs.forEach((f, i) => {
    gap(cursor, f.t)
    const editsHere = edits.filter((e) => e.range[0] <= f.t && f.t < e.range[1])
    const reasons = [
      !f.hz && 'unvoiced',
      f.harmonic && 'harmonic',
      f.leak && 'bleed',
      f.peak >= -0.2 && 'clip',
      gate != null && f.level < gate && 'gate',
      f.confidence != null && f.confidence < 0.5 && 'low_confidence',
      editsHere.some((e) => e.action === '제외') && 'excluded',
      editsHere.filter((e) => e.action === '보류' || e.action === '확인').at(-1)?.action === '보류' && 'held',
    ].filter(Boolean)
    const older = at(track.originalFrames, f.t)
    const original = older && Math.abs(older.t - f.t) < 0.01 ? older : undefined
    cursor = Math.min(r[1], f.t + step)
    rows.push([
      ...head(f.t),
      original && original.hz > 0 ? original.hz : '',
      f.hz > 0 ? f.hz : '',
      Number(voiced(f)),
      f.confidence ?? '',
      f.clarity,
      !reasons.length && voiced(after[i]) ? after[i].hz : '',
      f.level,
      reasons.join('|'),
      editsHere.length ? JSON.stringify(editsHere) : '',
      cursor,
      SR,
      original ? (track.originalEngine ?? '') : '',
      original?.t ?? '',
      original?.confidence ?? '',
      gate ?? '',
      tuning,
      f.harmonic && f.hz > 0 ? f.hz : '',
      f.alternatePeriod?.hz ?? '',
      Number(!!f.leak),
      Number(f.peak >= -0.2),
    ])
  })
  gap(cursor, r[1])
  return csv(rows)
}
export function detectionFile(track: Track, take: Summary, r: Segment) {
  return pitchCsv(track, r, take.edits ?? [], take.conditions?.a4, take.conditions?.gate)
}
