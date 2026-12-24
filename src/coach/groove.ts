import { SR, freq, clamp, type Segment, type Song } from '../audio/core.ts'
import { piano, type Tone } from './piano.ts'
import { clock, type Sheet } from './score.ts'
export type Groove = {
  text: string
  pattern: number[]
  bpm: number
  swing: number
  late: number
  root: number
}
export const qualities: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  '7sus4': [0, 5, 7, 10],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  sus4: [0, 5, 7],
  m7b5: [0, 3, 6, 10],
  '9': [0, 4, 7, 10, 14],
  m9: [0, 3, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
}
export function chord(symbol: string) {
  return chordInfo(symbol).tones
}
const chroma = (s: string) =>
  [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(s[0])] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0)
export function chordInfo(symbol: string) {
  const m = /^([A-G][#b]?)([a-z0-9]*)(?:\/([A-G][#b]?))?$/.exec(symbol.replace(/♯/g, '#').replace(/♭/g, 'b'))
  if (!m || !Object.hasOwn(qualities, m[2])) throw Error('코드를 확인하세요. 예) Dm7 G7 Cmaj7 Am7')
  const root = chroma(m[1]),
    bass = m[3] ? chroma(m[3]) : root
  return { root, bass, tones: qualities[m[2]].map((d) => root + d), suffix: m[2], slash: !!m[3] }
}
export function groove(g: Groove, a4: number): Song {
  const symbols = g.text.trim().split(/\s+/)
  if (symbols.length > 16 || !g.pattern.some(Boolean))
    throw Error('한 칸 이상 켜고 16마디 이내로 지정하세요.')
  const beat = 60 / g.bpm,
    tones: Tone[] = []
  const duration = 0.3 + symbols.length * beat * 4 + 0.28
  const backing = new Float32Array(Math.ceil(duration * SR))
  function strike(note: number, t: number, d: number, level: number) {
    const first = Math.round(t * SR),
      f = freq(note, a4)
    for (let j = 0; j < d * SR; j++) {
      const x = j / SR,
        p = 2 * Math.PI * f * x
      backing[first + j] +=
        level *
        Math.min(1, x * 240, (d - x) * 125) *
        Math.exp(-x * 2) *
        (Math.sin(p) + 0.25 * Math.sin(2 * p))
    }
  }
  for (const [i, symbol] of symbols.entries()) {
    const { tones: offsets, bass } = chordInfo(symbol),
      down = 0.3 + 4 * i * beat
    const root = offsets[0] + 12 * Math.round((g.root - offsets[0]) / 12)
    const notes = offsets.map((v) => v + root - offsets[0])
    for (let j = 0; j < 4; j++) {
      const t = down + j * beat
      strike(j % 2 ? 99 : 87, t, 0.05, j % 2 ? 0.09 : 0.045)
      if (!(j % 2)) strike(root - 24 + ((bass - offsets[0] + 12) % 12), t, beat * 1.5, 0.16)
      if (j === 0 || j === 2)
        for (const n of notes) strike(n - 12, t + (j ? 0.5 * beat : 0), beat * 0.86, 0.06)
    }
    let x = 0
    g.pattern.forEach((velocity, j) => {
      if (!velocity) return
      const begin = down + (Math.floor(j / 2) + (j % 2 ? g.swing / 100 : 0)) * beat
      const t = begin + g.late / 1000
      const note = notes[x++ % notes.length]
      tones.push({
        note,
        start: t,
        end: t + Math.min(beat * 0.24, 0.23),
        accent: velocity === 2,
        text: x === 1 ? symbol : 'あ',
      })
    })
  }
  const song = piano(tones, '그루브 · ' + g.text, a4, 'groove-' + JSON.stringify([g, a4]))
  const padded = new Float32Array(backing.length)
  padded.set(song.guide!.samples.subarray(0, padded.length))
  song.guide!.samples = padded
  song.duration = duration
  song.backing = backing
  song.groove = g
  return song
}
export function auditionCut(
  from: number,
  length: number,
  beats: number,
  unit: number,
  bpm: number,
  tempo: number,
  duration: number,
  sheet?: Sheet,
): Segment {
  if (!sheet) return [from, Math.min(duration, from + (((length * beats * 4) / unit) * 60) / bpm / tempo)]
  const at = clock(sheet.tempo)
  let a = 0,
    b = 20000
  for (let k = 0; k < 45; k++) {
    const mid = (a + b) / 2
    if (at(mid) < from * tempo) a = mid
    else b = mid
  }
  const end = at(a + (length * beats * 4) / unit) / tempo
  return [from, clamp(end, from, duration)]
}
