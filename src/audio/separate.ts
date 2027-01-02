import { blockSources } from './blocks.ts'

export const separatorNames = {
  neri: 'Neri Ultra v5',
  'v1-Small': 'Stem Fission v1-Small',
  'v1-Large': 'Stem Fission v1-Large',
} as const
export const vocalModelNames = {
  bgv: 'Gabox Karaoke HY',
  dereverb: 'gilliaan DeEffect',
  duet: 'UNMIXX',
} as const
export type SeparationModel = keyof typeof separatorNames
export const efforts = { medium: 'Medium', high: 'High', highest: 'Highest' } as const
export type Effort = keyof typeof efforts
// Runpod catalog IDs. Keep a selected GPU available even at zero stock.
export const runpodGPUs = {
  'NVIDIA GeForce RTX 4090': 'RTX 4090',
  'NVIDIA GeForce RTX 5090': 'RTX 5090',
  'NVIDIA GeForce RTX 3090': 'RTX 3090',
  'NVIDIA RTX A5000': 'RTX A5000',
  'NVIDIA RTX A6000': 'RTX A6000',
  'NVIDIA RTX 6000 Ada Generation': 'RTX 6000 Ada',
  'NVIDIA RTX PRO 6000 Blackwell Server Edition': 'RTX PRO 6000 Blackwell',
  'NVIDIA A40': 'A40',
  'NVIDIA L4': 'L4',
  'NVIDIA L40S': 'L40S',
  'NVIDIA A100 80GB PCIe': 'A100 PCIe',
  'NVIDIA A100-SXM4-80GB': 'A100 SXM',
  'NVIDIA H100 80GB HBM3': 'H100 SXM',
  'NVIDIA H100 NVL': 'H100 NVL',
  'NVIDIA H200': 'H200',
  'NVIDIA B200': 'B200',
} as const
export type RunpodGPU = keyof typeof runpodGPUs
export type Fission = {
  model: Exclude<SeparationModel, 'neri'>
  effort: Effort
  bgv?: boolean
  dereverb?: boolean
  unmixx?: boolean
  runpod: boolean
  gpu: RunpodGPU
}
export type Separator = 'neri' | Fission
export const neriSamples = 767 * 441

// A narrow desktop window can still use an installed Python engine.
export function mobileSeparation(n = globalThis.navigator) {
  return (
    'StvorhySeparation' in globalThis ||
    /Android|Mobile|iPhone|iPad|iPod/i.test(n?.userAgent ?? '') ||
    (n?.platform === 'MacIntel' && n.maxTouchPoints > 1) ||
    !!(n as (Navigator & { userAgentData?: { mobile: boolean } }) | undefined)?.userAgentData?.mobile
  )
}

export function separate(left: Float32Array, right: Float32Array, progress: (n: number) => void) {
  // Only the parent has the Tauri or Android bridge. Transfer one fixed
  // stereo window at a time and retain the source until inference succeeds.
  return separateBlocks(
    left,
    right,
    (input) =>
      new Promise<Float32Array>((resolve, reject) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) => {
          port1.close()
          if (data instanceof Float32Array) resolve(data)
          else reject(Error('보컬 분리를 완료하지 못했습니다. 모델 파일과 기기 메모리를 확인하세요.'))
        }
        self.postMessage({ native: port2, input }, { transfer: [port2, input.buffer] })
      }),
    progress,
  )
}

export async function separateBlocks(
  left: Float32Array,
  right: Float32Array,
  run: (input: Float32Array<ArrayBuffer>) => Promise<Float32Array>,
  progress: (value: number) => void,
) {
  const n = left.length
  if (!n || right.length !== n) throw Error('보컬 분리 입력 길이가 올바르지 않습니다.')
  const size = neriSamples
  const hop = Math.floor(size * 0.94)
  const fade = size - hop
  // Anchor the last complete window at the end, even for a nearly full overlap.
  const starts: number[] = []
  for (let s = 0; s < n - size; s += hop) starts.push(s)
  starts.push(Math.max(0, n - size))
  const guide = new Float32Array(n),
    backing = new Float32Array(n)
  const complete = starts.filter((s) => s + size <= n)
  const windows = (x: Float32Array) => complete.map((s) => x.subarray(s, s + size))
  const ids = blockSources(windows(left), left === right ? undefined : windows(right))
  const reuse = new Map(complete.map((s, i) => [s, complete[ids[i]]]))
  const lastUse = new Map<number, number>()
  for (const [s, first] of reuse) if (s !== first) lastUse.set(first, s)
  const saved = new Map<number, Float32Array>()
  for (const [index, start] of starts.entries()) {
    const key = reuse.get(start) ?? start
    let y = saved.get(key)
    const to = Math.min(size, n - start)
    if (!y) {
      const input = new Float32Array(2 * size)
      input.set(left.subarray(start, start + to))
      input.set(right.subarray(start, start + to), size)
      y = await run(input)
      if (y.length !== size || !y.every(Number.isFinite)) throw Error('보컬 분리 결과가 올바르지 않습니다.')
      if (lastUse.has(key)) saved.set(key, y)
    }
    if (lastUse.get(key) === start) saved.delete(key)
    for (let i = 0; i < to; i++) {
      let w = 1
      if (start > 0 && i < fade) w = (i + 1) / (fade + 1)
      else if (start + size < n && i >= hop) w = (size - i) / (fade + 1)
      guide[start + i] += w * y[i]
      backing[start + i] += w
    }
    progress((index + 1) / starts.length)
  }
  for (let i = 0; i < n; i++) {
    guide[i] /= backing[i]
    backing[i] = 0.5 * (left[i] + right[i]) - guide[i]
  }
  return { guide, backing }
}
