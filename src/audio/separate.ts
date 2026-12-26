import { blockSources } from './blocks.ts'

export type Separator = 'neri' | 'gabor'
export const separatorNames = { neri: 'Neri Ultra v5', gabor: 'Gaborformer 6-stem' } as const
export const neriSamples = 767 * 441
const gaborSamples = 8 * 44100

// Screen width also changes in a desktop window. Android tablets and iPads
// must keep the mobile restriction even when requesting a desktop layout.
export function mobileSeparation(n = globalThis.navigator) {
  return (
    'StvorhySeparation' in globalThis ||
    /Android|Mobile|iPhone|iPad|iPod/i.test(n?.userAgent ?? '') ||
    (n?.platform === 'MacIntel' && n.maxTouchPoints > 1) ||
    !!(n as (Navigator & { userAgentData?: { mobile: boolean } }) | undefined)?.userAgentData?.mobile
  )
}
export function separatorForDevice(model?: Separator, mobile = mobileSeparation()): Separator {
  return !mobile && model === 'gabor' ? 'gabor' : 'neri'
}

export function separate(
  left: Float32Array,
  right: Float32Array,
  progress: (n: number) => void,
  model: Separator,
) {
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
    model,
  )
}

export async function separateBlocks(
  left: Float32Array,
  right: Float32Array,
  run: (input: Float32Array<ArrayBuffer>) => Promise<Float32Array>,
  progress: (value: number) => void,
  model: Separator = 'neri',
) {
  const n = left.length
  if (!n || right.length !== n) throw Error('보컬 분리 입력 길이가 올바르지 않습니다.')
  const gabor = model === 'gabor'
  const size = gabor ? gaborSamples : neriSamples
  const hop = gabor ? size / 2 : Math.floor(size * 0.94)
  const fade = size - hop
  // Gaborformer pads both ends by half a window. Neri anchors its last
  // complete window at the end of the song, including a nearly full overlap.
  const starts: number[] = []
  if (gabor) for (let s = -hop; s < n; s += hop) starts.push(s)
  else {
    for (let s = 0; s < n - size; s += hop) starts.push(s)
    starts.push(Math.max(0, n - size))
  }
  const guide = new Float32Array(n),
    backing = new Float32Array(n)
  const complete = starts.filter((s) => s >= 0 && s + size <= n)
  const windows = (x: Float32Array) => complete.map((s) => x.subarray(s, s + size))
  const ids = blockSources(windows(left), left === right ? undefined : windows(right))
  const reuse = new Map(complete.map((s, i) => [s, complete[ids[i]]]))
  const lastUse = new Map<number, number>()
  for (const [s, first] of reuse) if (s !== first) lastUse.set(first, s)
  const saved = new Map<number, Float32Array>()
  for (const [index, start] of starts.entries()) {
    const key = reuse.get(start) ?? start
    let y = saved.get(key)
    const from = Math.max(0, -start),
      to = Math.min(size, n - start)
    if (!y) {
      const input = new Float32Array(2 * size)
      input.set(left.subarray(start + from, start + to), from)
      input.set(right.subarray(start + from, start + to), size + from)
      y = await run(input)
      if (y.length !== size || !y.every(Number.isFinite)) throw Error('보컬 분리 결과가 올바르지 않습니다.')
      if (lastUse.has(key)) saved.set(key, y)
    }
    if (lastUse.get(key) === start) saved.delete(key)
    for (let i = from; i < to; i++) {
      let w = 1
      if (gabor) w = (2 * Math.min(i + 1, size - i)) / (size + 1)
      else if (start > 0 && i < fade) w = (i + 1) / (fade + 1)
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
