import { db, freq, noteName, SR, step, type Frame, type Song } from '../audio/core.ts'
import type { Pattern } from './book.ts'

export type Tone = { start: number; end: number; note: number; accent?: boolean; text?: string }
export const patternDefault: Pattern = {
  name: '리프와 도약',
  score: '0 7 5:0.5 4:0.5 2:0.5 0:1.5 -',
  root: 60,
  bpm: 84,
  rounds: 1,
  shift: 1,
  vowel: 'あ',
}
export const rootAt = (p: Pattern, i: number) =>
  p.root + p.shift * (p.turn && i >= p.turn ? 2 * (p.turn - 1) - i : i)
export function parseBeat(token: string) {
  const match = /^(!?)(-?\d+|-)(?::(\d+(?:\.\d+)?))?$/.exec(token)
  if (!match) throw Error('반음 수 또는 쉼표(-) 뒤에 박수를 적으세요. 예) 0:1 7:0.5 -:1')
  return {
    length: Number(match[3] ?? 1),
    offset: match[2] === '-' ? null : Number(match[2]),
    accent: !!match[1],
  }
}
export function sequence(p: Pattern) {
  let t = 0.24
  const tones: Tone[] = []
  if (
    !p.score.trim() ||
    !Number.isInteger(p.rounds) ||
    p.rounds < 1 ||
    p.rounds > 12 ||
    !(p.bpm >= 40 && p.bpm <= 220)
  )
    throw Error('음형과 속도를 확인하세요.')
  for (let i = 0; i < p.rounds; i++)
    for (const token of p.score.trim().split(/\s+/)) {
      const { length, offset, accent } = parseBeat(token),
        end = t + (60 * length) / p.bpm
      if (length < 0.125 || end > 180) throw Error('최소 ⅛박, 최대 3분까지 만들 수 있어요.')
      if (offset != null) {
        const note = rootAt(p, i) + offset
        if (!(note >= 21 && note <= 108)) throw Error('A0~C8 안에서 시작 음과 이동 폭을 조절하세요.')
        tones.push({
          start: t,
          end,
          note,
          accent,
          text: p.vowel.trim().split(/\s+/)[tones.length % p.vowel.trim().split(/\s+/).length],
        })
      }
      t = end
    }
  if (!tones.length) throw Error('음이 하나 이상 필요합니다.')
  return tones
}
// Index the synthetic guide without retaining samples for every library entry.
export function pianoPlan(tones: Tone[], name: string, a4: number, uid = crypto.randomUUID() as string) {
  const last = tones.at(-1)
  if (!last || tones.length > 5000 || !(last.end > 0 && last.end < 900))
    throw Error('15분 미만의 단선율을 선택하세요.')
  const duration = last.end + 0.32,
    frames: Frame[] = []
  const cues = tones.map(({ start: t, note, text }) => ({ t, text: text || noteName(note) }))
  for (const { start, end, note } of tones) {
    const hz = freq(note, a4)
    const length = (end - start) * 0.96
    if (!Number.isFinite(hz) || start < 0 || !(length > 0) || end > duration)
      throw Error('음표 길이와 음높이를 확인하세요.')
  }
  for (let i = 0, j = 0, lastTone = -1; i * step < duration; i++) {
    const t = i * step
    while (j < tones.length && t >= tones[j].end) j++
    const n = tones[j],
      hz = n && t >= n.start && t < n.end - 0.04 * (n.end - n.start) ? freq(n.note, a4) : 0
    const level = db(hz ? 0.2 : 0)
    frames.push({
      t,
      hz,
      clarity: hz ? 1 : 0,
      confidence: hz ? 1 : 0,
      level,
      peak: level + 3,
      ring: 0,
      air: 0,
      center: hz,
    })
    // The short release between strikes can fall entirely between frames.
    // Keep the known attack, including repeated notes of the same pitch.
    if (hz && j !== lastTone) {
      frames[i].boundary = 'start'
      lastTone = j
    }
  }

  const lyrics: Song['lyrics'] = { language: 'ja', cues }
  const render = (): Song => {
    const samples = new Float32Array(Math.ceil(duration * SR))
    for (const { start, end, note, accent } of tones) {
      const hz = freq(note, a4)
      const length = (end - start) * 0.96
      for (let j = 0; j < length * SR; j++) {
        const t = j / SR,
          phase = 2 * Math.PI * t * hz
        const env =
          Math.min(1, t * 170, (length - t) * 65) * (0.44 + 0.56 * Math.exp(-4 * t)) * (accent ? 0.48 : 0.31)
        samples[Math.round(start * SR) + j] =
          env *
          (Math.sin(phase) +
            0.35 * Math.sin(phase * 2.001) +
            0.18 * Math.sin(phase * 3.004) * Math.exp(-3 * t))
      }
    }
    return { uid, name, kind: '건반 음형', duration, guide: { samples, frames, start: 0 }, lyrics }
  }
  return { uid, name, duration, lyrics, frames, render }
}
// A dry struck-string guide with separate note envelopes. Silence is kept on the time axis.
export function piano(tones: Tone[], name: string, a4: number, uid = crypto.randomUUID() as string): Song {
  return pianoPlan(tones, name, a4, uid).render()
}
export function playNotes(ctx: AudioContext, notes: number[], a4: number, chord = false) {
  const stop: OscillatorNode[] = []
  notes.forEach((n, i) => {
    const o = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime + 0.02 + (chord ? 0 : 0.6 * i)
    o.frequency.value = freq(n, a4)
    o.type = 'triangle'
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(chord ? 0.28 / Math.sqrt(notes.length) : 0.3, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58)
    o.connect(g).connect(ctx.destination)
    o.start(t)
    o.stop(t + 0.6)
    stop.push(o)
  })
  return () => stop.forEach((o) => o.stop())
}
