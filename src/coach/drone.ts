import { ui } from '../i18n/index.ts'
import { freq, SR, clamp, type Song } from '../audio/core.ts'
import { piano, type Tone } from './piano.ts'

export const modes = [
  {
    name: '힌두스타니 · 부팔리',
    notes: ['Sa', 'Re', 'Ga', 'Pa', 'Dha', 'Sa′'],
    ratios: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2],
    beats: 16,
    groups: [0, 4, 8, 12],
    cycle: '틴탈',
    hint: 'Sa에서 출발해 Re–Ga로 올라갑니다. Pa–Ga–Re로 내려와 Sa에 머물러 보세요.',
  },
  {
    name: '카르나틱 · 모하남',
    notes: ['Sa', 'Ri₂', 'Ga₃', 'Pa', 'Dha₂', 'Sa′'],
    ratios: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2],
    beats: 8,
    groups: [0, 4, 6],
    cycle: '아디 탈라',
    hint: '처음 네 박은 한 묶음, 이어 두 박씩 두 번 셉니다. 같은 음을 두 번씩 부르고 한 번씩으로 줄입니다.',
  },
  {
    name: '힌두스타니 · 바이라브',
    notes: ['Sa', 're', 'Ga', 'Ma', 'Pa', 'dha', 'Ni', 'Sa′'],
    ratios: [1, 16 / 15, 5 / 4, 4 / 3, 3 / 2, 8 / 5, 15 / 8, 2],
    beats: 16,
    groups: [0, 4, 8, 12],
    cycle: '틴탈',
    hint: '낮은 re와 dha가 돌아오는 곳을 듣습니다. 음높이의 움직임은 강사의 낭독과 가창을 따로 들어 보세요.',
  },
]
export const paths = ['지속음만', '상행과 하행', '음마다 두 번', '세 음씩 전진', '자유 선율']
export type Drone = {
  mode: number
  root: number
  fine: number
  bpm: number
  cycles: number
  fifth: boolean
  path: number
  pulse: boolean
  amount: number
  droneGain?: number
  pulseGain?: number
  swara?: { names: string[]; movements: string[]; display: 'both' | 'name' | 'degree' }
}
export const degrees = (mode: number) =>
  mode === 2 ? ['1', '♭2', '3', '4', '5', '♭6', '7', '8'] : ['1', '2', '3', '5', '6', '8']
export const motions = ['steady', 'slide', 'oscillate', 'free']
export function swaraDegrees(o: Drone, a4: number) {
  const m = modes[o.mode]
  const sa = freq(o.root + o.fine / 100, a4)
  return m.ratios.map((ratio, i) => {
    const degree = degrees(o.mode)[i]
    const name = o.swara?.names[i]?.trim() || m.notes[i]
    const motion = o.swara?.movements[i] ?? 'free'
    return {
      degree,
      name,
      motion,
      ratio,
      hz: sa * ratio,
      text:
        !o.swara || o.swara.display === 'name'
          ? name
          : o.swara.display === 'degree'
            ? degree
            : name + ' · ' + degree,
    }
  })
}
export function validSwara(o: Drone) {
  const m = modes[o?.mode],
    v = o?.swara
  return (
    !!m &&
    !!v &&
    Number.isInteger(o.root) &&
    o.root >= 36 &&
    o.root <= 77 &&
    Number.isFinite(o.fine) &&
    Math.abs(o.fine) <= 50 &&
    Number.isFinite(o.bpm) &&
    o.bpm >= 48 &&
    o.bpm <= 180 &&
    Number.isInteger(o.cycles) &&
    o.cycles >= 1 &&
    o.cycles <= 10 &&
    [o.pulseGain, o.droneGain].every((k) => k != null && Number.isFinite(k) && k >= 0 && k <= 1) &&
    Number.isFinite(o.amount) &&
    o.amount >= 0 &&
    o.amount <= 1 &&
    [1, 2, 3].includes(o.path) &&
    typeof o.fifth === 'boolean' &&
    o.pulse === true &&
    ['both', 'name', 'degree'].includes(v.display) &&
    Array.isArray(v.names) &&
    Array.isArray(v.movements) &&
    [v.names, v.movements].every((xs) => xs.length === m.notes.length) &&
    v.names.every((name) => typeof name === 'string' && name.trim() && name.length <= 12) &&
    v.movements.every((x) => motions.includes(x))
  )
}
export function previousSwara(uid?: string): Drone | undefined {
  if (!uid?.startsWith('drone-') || uid.length > 4000) return
  try {
    const val = JSON.parse(uid.slice(6, uid.lastIndexOf('/')))
    if (validSwara(val)) return val
  } catch {
    /* earlier or imported guide */
  }
}
// Fractional delay with a one-pole allpass and symmetric loop damping.
// The contact sound is a bounded, one-sided nonlinearity on the output,
// outside the delay feedback: this approximates the buzz, not bridge forces.
export function pluck(hz: number, amount: number, seed: number) {
  const period = SR / hz,
    N = Math.floor(period) - 1,
    frac = period - 1 - N
  const line = new Float64Array(N)
  const all = (1 - frac) / (1 + frac),
    damp = Math.exp(-1.5 / hz)
  const signal = new Float32Array(4.8 * SR)
  let last = 0,
    last2 = 0,
    x = 0,
    y = 0,
    dc = 0,
    low = 0
  for (let j = 0; j < N; j++) {
    seed = (1664525 * seed + 1013904223) >>> 0
    const a = j / N
    line[j] =
      0.57 * Math.sin(a * 2 * Math.PI) +
      0.24 * Math.sin(a * 6 * Math.PI) +
      0.12 * Math.sin(a * 10 * Math.PI) +
      0.13 * (seed / 2 ** 32 - 0.5)
  }
  for (let j = 0, k = 0; j < signal.length; j++) {
    const v = line[k],
      lp = 0.16 * (last2 + v) + 0.68 * last
    last2 = last
    last = v
    const z = x + all * (lp - y)
    x = lp
    y = z
    line[k] = damp * z
    k = (k + 1) % N
    const contact = Math.max(0, v - 0.07)
    const buzz = amount * Math.tanh(32 * contact)
    dc += 0.008 * (buzz - dc)
    low += 0.42 * (v + 0.57 * (buzz - dc) - low)
    signal[j] = low * Math.min(1, j / 290, (signal.length - j) / 3000)
  }
  return signal
}
export function drone(o: Drone, a4: number): Song {
  const tradition = modes[o.mode],
    sa = freq(o.root + o.fine / 100, a4)
  if (
    !tradition ||
    !paths[o.path] ||
    (o.swara && !validSwara(o)) ||
    ![o.droneGain ?? 1, o.pulseGain ?? 1].every((v) => v >= 0 && v <= 1) ||
    !(
      sa > 50 &&
      sa < 800 &&
      o.cycles >= 1 &&
      o.cycles <= 10 &&
      o.bpm >= 48 &&
      o.bpm <= 180 &&
      o.amount >= 0 &&
      o.amount <= 1
    )
  )
    throw Error('지속음 범위와 속도를 확인하세요.')
  const unit = 60 / o.bpm,
    N = o.cycles * tradition.beats,
    duration = N * unit
  const bed = new Float32Array(Math.ceil(duration * SR))
  const tones: Tone[] = []
  const seq = tradition.notes.map((_, i) => i)
  const scale = [...seq, ...seq.slice(1, -1).reverse()]
  const pattern =
    o.path === 2
      ? scale.flatMap((n) => [n, n])
      : o.path === 3
        ? seq.slice(0, -2).flatMap((n) => [n, n + 1, n + 2])
        : scale
  const labels = swaraDegrees(o, a4),
    motions: string[] = []
  for (let beat = 0; beat < N; beat++) {
    const t = beat * unit,
      index = beat === N - 1 ? 0 : pattern[beat % pattern.length]
    if (o.path > 0 && o.path < 4)
      tones.push({
        start: t,
        end: t + unit,
        note: o.root + o.fine / 100 + 12 * Math.log2(tradition.ratios[index]),
        text: labels[index].text,
      })
    motions.push(labels[index].motion)
    if (o.pulse) {
      const strong = tradition.groups.includes(beat % tradition.beats)
      const rate = strong ? (beat % tradition.beats === 0 ? 920 : 700) : 470
      for (let j = 0; j < 0.08 * SR; j++)
        bed[Math.round(t * SR) + j] +=
          (o.pulseGain ?? 1) *
          (strong ? 0.16 : 0.08) *
          Math.exp(-j / 620) *
          Math.sin((2 * Math.PI * rate * j) / SR)
    }
  }
  const strings =
    o.droneGain === 0
      ? []
      : [o.fifth ? 0.75 : 2 / 3, 1, 1.0018, 0.5].map((r, i) => pluck(sa * r, o.amount, 93 + i))
  for (let cycle = -2; cycle * 3.8 < duration; cycle++) {
    for (let i = 0; i < strings.length; i++) {
      const at = Math.round(SR * (cycle * 3.8 + [0, 0.84, 1.68, 2.49][i]))
      const string = strings[i]
      for (let j = Math.max(0, -at); j < Math.min(bed.length - at, string.length); j++)
        bed[j + at] += string[j] * 0.255 * (o.droneGain ?? 1)
    }
  }
  for (let j = 0; j < bed.length; j++)
    bed[j] = clamp(bed[j] * Math.min(1, j / 1200, (bed.length - j) / 4200), -0.97, 0.97)
  const name = tradition.name + ' · ' + paths[o.path],
    uid = 'drone-' + JSON.stringify(o) + '/' + a4
  const song: Song = tones.length ? piano(tones, name, a4, uid) : { name, uid, kind: '탄푸라', duration }
  if (song.lyrics) {
    song.lyrics.language = 'multi'
    song.lyrics.cues = song.lyrics.cues.map((q, i) => ({
      ...q,
      lang: 'other',
      allowed: o.swara ? motions[i] : undefined,
    }))
  }
  song.kind = '탄푸라'
  song.backing = bed
  song.bedName = ui('탄푸라 · Sa') + ' ' + sa.toFixed(1) + ' Hz'
  return song
}
