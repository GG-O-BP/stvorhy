import { SR, type Song } from '../audio/core.ts'
export type Pulse = {
  group: string
  bpm: number
  unit: number
  divide: number
  bars: number
  change: number
  quiet: number
}
export type Tick = {
  time: number
  bar: number
  strong: boolean
  beat: number
  sub: number
  count: number
  speed: number
}
export const meterDefault: Pulse = {
  group: '4 3 2+3 3+2+2',
  unit: 4,
  bpm: 88,
  bars: 8,
  change: 0,
  divide: 2,
  quiet: 0,
}
export function beatMap(p: Pulse) {
  const groups = p.group
    .trim()
    .split(/\s+/)
    .map((v) => v.split('+').map(Number))
  if (
    !groups.length ||
    groups.length > 32 ||
    !groups.every(
      (row) =>
        row.every((x) => Number.isInteger(x) && x >= 1 && x <= 16) && row.reduce((a, b) => a + b) <= 32,
    ) ||
    ![2, 4, 8, 16].includes(p.unit) ||
    ![1, 2, 3, 4, 6].includes(p.divide) ||
    ![p.bpm, p.bars, p.change, p.quiet].every(Number.isInteger) ||
    p.bars < 1 ||
    p.bars > 128 ||
    p.bpm < 40 ||
    p.bpm > 220 ||
    Math.abs(p.change) > 24 ||
    p.quiet < 0 ||
    p.quiet > 16
  )
    throw Error('박 묶음과 속도를 확인하세요. 한 마디에 1~32박까지 넣을 수 있습니다.')
  const events: Tick[] = []
  let time = 0
  for (let bar = 0; bar < p.bars; bar++) {
    const row = groups[bar % groups.length],
      count = row.reduce((a, b) => a + b)
    const speed = Math.max(40, Math.min(220, p.bpm + p.change * bar))
    let beat = 0
    for (const n of row)
      for (let i = 0; i < n; i++, beat++)
        for (let sub = 0; sub < p.divide; sub++) {
          events.push({ time, bar, beat, sub, count, speed, strong: !i && !sub })
          time += 240 / (speed * p.unit * p.divide)
        }
    if (time > 360) throw Error('박자 연습은 한 번에 6분 이내로 만들어 주세요.')
  }
  return { events, time }
}
export function pulseSong(p: Pulse): Song {
  const { events, time } = beatMap(p)
  const backing = new Float32Array(Math.ceil(time * SR))
  for (const e of events) {
    if (p.quiet && e.bar % (p.quiet + 1) === p.quiet) continue
    const hz = e.strong ? (!e.beat ? 1640 : 1160) : e.sub ? 580 : 870
    const level = e.strong ? 0.42 : e.sub ? 0.078 : 0.21
    const k = Math.round(e.time * SR)
    for (let i = 0; i < Math.min(0.048 * SR, backing.length - k); i++)
      backing[i + k] += level * Math.sin((2 * Math.PI * i * hz) / SR) * Math.exp(-i / 420)
  }
  return {
    name: '변박 · ' + p.group + ' / ' + p.unit,
    kind: '박 연습',
    uid: 'pulse-' + JSON.stringify(p),
    duration: time,
    backing,
    bedName: '박자와 세분박',
    pulse: p,
  }
}
