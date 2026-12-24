import { type CaptureInfo, recoveryBuffer } from '../next/recovered.ts'
import { SR, step, type Segment, type Track } from '../../audio/core.ts'
import { assetKeys, discardRecovery, putAssets, readAsset, visitAssets } from '../../history.ts'
import { selectedFrames } from '../analysis.ts'
import { leakage } from '../acoustics.ts'
export class Recovery {
  readonly id = 'recover/' + Date.now() + '-' + crypto.randomUUID() + '/'
  readonly profile: string
  private until = 0
  private writes: Promise<void> = Promise.resolve()
  private error = false
  private release?: () => void
  private warn: () => void
  private info?: CaptureInfo
  constructor(profile: string, warn: () => void, info?: CaptureInfo) {
    this.info = info
    this.profile = profile
    this.warn = warn
    // A different tab should only offer to restore abandoned recordings.
    if (typeof globalThis.navigator?.locks?.query === 'function') {
      const untilSaved = new Promise<void>((resolve) => {
        this.release = resolve
      })
      void navigator.locks.request(this.id, () => untilSaved).catch(() => {})
    }
  }
  append(track: Track, end: number, final = false) {
    if (this.error || end <= this.until || (!final && end - this.until < SR)) return
    const start = this.until
    // Store the audio and matching extent atomically, including the final tail.
    const writes: [string, unknown][] = [[this.id + start, track.samples.slice(start, end)]]
    if (this.info) writes.push([this.id + 'timing', { info: this.info, extent: end }])
    this.until = end
    this.writes = this.writes
      .then(() => putAssets(this.profile, writes))
      .catch(() => {
        if (!this.error) this.warn()
        this.error = true
      })
  }
  async finish(saved: boolean) {
    try {
      await this.writes
      if (saved) await discard(this.profile, this.id)
    } finally {
      this.release?.()
    }
  }
}
export async function recoveries(profile: string) {
  const ids = await assetKeys(profile, 'recover/')
  const sessions = Array.from(
    new Set(ids.filter((k) => /\/\d+$/.test(k)).map((k) => k.slice(0, k.lastIndexOf('/') + 1))),
  )
  if (!sessions.length) return sessions
  const leases = await globalThis.navigator?.locks?.query?.().catch(() => undefined)
  return sessions.filter((id) => !leases?.held?.some((lock) => lock.name === id))
}
export const discard = discardRecovery
export async function recoverAudio(profile: string, id: string) {
  if (!id.startsWith('recover/') || id.split('/').length !== 3 || !(await recoveries(profile)).includes(id))
    throw Error('녹음 조각을 다시 확인하세요.')
  const keys = (await assetKeys(profile, id)).filter((k) => /^\d+$/.test(k.slice(id.length)))
  const meta = await readAsset<{ info: CaptureInfo; extent: number }>(profile, id + 'timing')
  const buffer = recoveryBuffer(meta?.info, meta?.extent)
  const offset = (key: string) => Number(key.slice(id.length))
  keys.sort((a, b) => offset(a) - offset(b))
  await visitAssets(profile, keys, (key, value) => buffer.append(offset(key), value))
  return buffer.finish()
}
export async function recover(profile: string, id: string) {
  return (await recoverAudio(profile, id)).samples
}
export type NoiseSpot = { kind: 'click' | 's' | 'pop' | 'bleed'; range: Segment }
export function spots(t: Track, r: Segment, bed?: Float32Array, offset = 0) {
  const rows: NoiseSpot[] = []
  const frames = selectedFrames(t.frames, r)
  for (let i = 1; i < frames.length - 1; i++) {
    const f = frames[i],
      prior = frames[i - 1],
      next = frames[i + 1]
    if (f.level < -55) continue
    const kind =
      f.peak - f.level > 15 && f.level - prior.level > 7 && f.level - next.level > 5
        ? 'click'
        : f.center > 4200 && f.air > 0.18
          ? 's'
          : f.level - prior.level > 9 && f.center < 550
            ? 'pop'
            : undefined
    if (!kind) continue
    const last = rows.at(-1)
    if (last?.kind === kind && f.t - last.range[1] < 0.07) last.range[1] = f.t + step
    else rows.push({ kind, range: [f.t, f.t + step] })
  }
  if (bed) {
    const a = Math.max(r[0], t.start),
      end = Math.min(r[1], t.start + t.samples.length / SR)
    for (let pos = a; pos < end; pos += 2) {
      const samples = t.samples.subarray(
        Math.round((pos - t.start) * SR),
        Math.round((Math.min(end, pos + 2) - t.start) * SR),
      )
      if (leakage({ samples, start: pos, frames: [] }, bed, offset))
        rows.push({ kind: 'bleed', range: [pos, pos + samples.length / SR] })
    }
  }
  return rows
}
export function soften(samples: Float32Array, r: Segment, regions: NoiseSpot[]) {
  const y = samples.slice()
  for (const {
    range: [a, b],
  } of regions) {
    const from = Math.round((a - r[0]) * SR),
      to = Math.round((b - r[0]) * SR)
    for (let i = Math.max(0, from - 400); i < Math.min(y.length, to + 400); i++)
      y[i] *= 1 - 0.65 * Math.min(1, (i - from + 400) / 400, (to + 400 - i) / 400)
  }
  return y
}
export function byteSize(v: unknown, seen = new Set<unknown>()): number {
  if (v == null || seen.has(v)) return 0
  if (typeof v === 'string') return v.length * 2
  if (typeof v !== 'object') return 8
  seen.add(v)
  if (ArrayBuffer.isView(v)) return v.byteLength
  if (v instanceof Blob) return v.size
  return Object.values(v).reduce((n: number, x) => n + byteSize(x, seen), 0)
}
