import { SR, freq, type Track } from '../../audio/core.ts'
import { chord, chordInfo } from '../groove.ts'
export const degrees = [0, 2, 4, 5, 7, 9, 11]
export const mod = (n: number) => ((n % 12) + 12) % 12
export const degreeName = (n: number, root: number, mode: number) => {
  const i = mod(Math.round(n - root))
  return (
    mode === 1
      ? ['Do', 'Di', 'Re', 'Ri', 'Mi', 'Fa', 'Fi', 'Sol', 'Si', 'La', 'Li', 'Ti']
      : ['1', '♯1', '2', '♯2', '3', '4', '♯4', '5', '♯5', '6', '♯6', '7']
  )[i]
}
export const chordNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export function transposeProgression(text: string, shift: number) {
  return text
    .trim()
    .split(/\s+/)
    .map((symbol) => {
      const { root, suffix, slash, bass } = chordInfo(symbol)
      return chordNames[mod(root + shift)] + suffix + (slash ? '/' + chordNames[mod(bass + shift)] : '')
    })
    .join(' ')
}
export function leading(symbols: string[], root: number, pick: number) {
  let last = root
  return symbols.map((symbol, i) => {
    const positions = chord(symbol)
      .slice(0, 3)
      .map((n, index) => ({ index, n: n + 12 * Math.round((last - n) / 12) }))
    const v = i ? positions.sort((a, b) => Math.abs(a.n - last) - Math.abs(b.n - last))[0] : positions[pick]
    last = v.n
    return { ...v, symbol }
  })
}
export function harmony(notes: number[], duration: number, a4 = 440) {
  const samples = new Float32Array(Math.floor(SR * duration))
  for (const n of notes) {
    const omega = (2 * Math.PI * freq(n, a4)) / SR
    for (let i = 0; i < samples.length; i++)
      samples[i] +=
        (0.55 * Math.sin(omega * i) * Math.min(1, i / 400, (samples.length - i) / 800)) / notes.length
  }
  return samples
}
export function attacks(track: Track, gate: number, separation = 0.1) {
  const x = track.samples,
    out: number[] = []
  let last = -1,
    power = 0
  for (let i = 0; i < x.length; i += 220) {
    let now = 0
    for (let j = i; j < Math.min(i + 220, x.length); j++) now += (x[j] * x[j]) / 220
    if (now > 10 ** (gate / 10) && now > power * 3 && i / SR - last > separation) {
      last = i / SR
      out.push(last + track.start)
    }
    power = 0.82 * power + 0.18 * now
  }
  return out
}
export function beatOffsets(heard: number[], targets: number[], period: number) {
  const used = new Set<number>()
  return targets.map((t) => {
    let best = -1
    heard.forEach((n, i) => {
      if (
        !used.has(i) &&
        Math.abs(n - t) < period / 2 &&
        (best < 0 || Math.abs(n - t) < Math.abs(heard[best] - t))
      )
        best = i
    })
    used.add(best)
    return best < 0 ? undefined : Math.round((heard[best] - t) * 1000)
  })
}
