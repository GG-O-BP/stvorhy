import { freq, SR, step, db, type Song, type Frame } from './core.ts'
export const drills = [
  {
    name: '멜로디 워밍업',
    guide: '모음을 하나 고르고, 다음 음으로 부드럽게 연결하세요.',
    seq: [0, 2, 4, 7, 9, 7, 4, 5, 7, 4, 2, 0, 4, 5, 9, 7, 5, 4, 2, 0],
  },
  {
    name: '5음 스케일',
    guide: '첫 음으로 돌아올 때까지 모음의 모양과 볼륨을 유지하세요.',
    seq: [0, 2, 4, 5, 7, 5, 4, 2, 0],
  },
  {
    name: '옥타브 아르페지오',
    guide: '1·3·5·8도를 오르내리며 도약 직후의 음정을 확인하세요.',
    seq: [0, 4, 7, 12, 7, 4, 0],
  },
  { name: '롱톤', guide: '한 호흡에 한 음씩, 피치와 크기를 고르게 유지하세요.', seq: [0, 2, 4, 5], beats: 5 },
  {
    name: '다이내믹 컨트롤',
    guide: '한 음에서 점점 크게, 다시 작게 부르며 피치를 유지하세요.',
    seq: [0, 0, 0],
    beats: 6,
  },
  {
    name: '비브라토',
    guide: '가이드의 진동 속도를 듣고, 긴 음에 규칙적인 변화를 주세요.',
    seq: [0, 4, 7, 4, 0],
    beats: 4,
  },
  {
    name: '반음 진행',
    guide: '한 칸씩 오르내리면서 각 음의 중심을 찾아보세요.',
    seq: [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0],
  },
  {
    name: '음색 대조',
    guide: '같은 음과 모음을 유지하면서 클린과 트왱 등 익숙한 두 음색을 번갈아 녹음해 보세요.',
    seq: [0, 0, 2, 2, 4, 4],
    beats: 3,
  },
]
export function exercise(
  index = 0,
  root = 60,
  bpm = 84,
  rounds = 1,
  demo = false,
  tuning = 440,
  ceiling?: number,
): Song {
  const drill = drills[index],
    notes = Array.from({ length: rounds }, (_, i) =>
      drill.seq.map((n) => root + n + i).filter((n) => ceiling == null || n <= ceiling),
    ).flat()
  const beat = 60 / bpm,
    span = (drill.beats ?? 1) * beat
  const duration = notes.length * span + 0.7
  const backing = new Float32Array(Math.ceil(duration * SR))
  function build(student: boolean) {
    const samples = new Float32Array(student ? Math.round(7.42 * SR) : backing.length),
      frames: Frame[] = []
    let phase = 0
    const point = (t: number) => {
      const z = (t - 0.24) / span,
        j = Math.floor(z),
        u = z - j
      if (j < 0 || j >= notes.length || (!demo && u > 0.973)) return { hz: 0, amp: 0 }
      const depth = index === 5 ? 0.37 : student ? 0.09 + 0.12 * u : 0.018
      const delta =
        depth * Math.sin(t * 34.1) +
        (student
          ? 0.18 * Math.sin(t * 8) +
            0.062 * Math.cos(t * 22) +
            0.4 * Math.exp(-u * 7) * Math.sin(8 * j) -
            0.8 * Math.exp(-u * 20)
          : 0)
      const glide = student && j && j % 4 ? (notes[j - 1] - notes[j]) * Math.exp(-u * 9) : 0
      const hz = freq(notes[j] + delta + glide, tuning)
      let amp =
        0.33 *
        (demo
          ? Math.max(j % 4 ? 0.28 : 0.004, Math.min(1, u * 7, (1 - u) * 5))
          : Math.min(1, u * 14, (0.973 - u) * 12))
      if (student) amp *= 0.72 + 0.16 * Math.sin(t * 8) + 0.09 * Math.cos(t * 41) + 0.13 * Math.cos(t * 4)
      if (demo) amp *= 0.83 + 0.14 * Math.sin(t * 4.3) - 0.15 * Math.cos(t * 7.3)
      if (index === 4) amp *= 0.05 + 0.95 * Math.sin(Math.PI * u) ** 2
      else amp *= 1 - 0.38 * u + 0.12 * Math.sin(5 * j)
      return { hz, amp }
    }
    for (let i = 0; i < samples.length; i++) {
      const t = i / SR,
        { hz, amp } = point(t)
      phase += (hz * 2 * Math.PI) / SR
      samples[i] =
        amp *
        (Math.sin(phase) +
          0.33 * Math.sin(2 * phase) +
          0.16 * Math.sin(3 * phase) +
          0.09 * Math.sin(4 * phase))
      if (!student) {
        const b = Math.max(0, t - 0.24),
          f = freq(root - 12 + [0, 5, 7, 0][Math.floor(b / beat / 4) % 4], tuning),
          u = b % beat
        const r = u * 2 * Math.PI * f
        backing[i] =
          0.105 *
          (Math.sin(r) + 0.58 * Math.sin(r * 1.5) + 0.3 * Math.sin(r * 2)) *
          Math.exp(-4 * u) *
          Math.min(1, 120 * u, 100 * (beat - u))
      }
    }
    for (let i = 0; i < samples.length / SR / step; i++) {
      const t = i * step,
        { hz, amp } = point(t)
      frames.push({
        t,
        hz,
        clarity: hz ? 0.99 : 0,
        level: db(amp * 0.76),
        peak: db(amp * 1.18),
        ring: 0,
        air: 0,
        center: hz * 1.17,
        vibrato: index === 5 ? 5.4 : undefined,
      })
    }
    return { samples, frames, start: 0 }
  }
  return {
    uid: ['exercise', index, root, bpm, rounds, tuning, ...(ceiling == null ? [] : [ceiling])].join('-'),
    name: drill.name,
    kind: demo ? '예시' : '트레이닝',
    duration,
    guide: build(false),
    backing,
    student: demo ? build(true) : undefined,
  }
}

// Built-in exercise IDs predate localization. A file called “비브라토”
// is still a file and must not change scoring or the review panel.
export function drillIndex(song: Pick<Song, 'uid' | 'kind' | 'name'>) {
  if (song.kind !== '트레이닝' && song.kind !== '예시') return -1
  if (!song.uid) return drills.findIndex((d) => d.name === song.name)
  const id = /^exercise-(\d+)-/.exec(song.uid)
  return id && drills[+id[1]] ? +id[1] : -1
}
