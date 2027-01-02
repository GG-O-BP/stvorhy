import { SR, clamp } from './core.ts'
import { copyStem } from './mix.ts'

// Leave a short dispatch window after all PCM copies, even on devices where
// currentTime advances in chunks of several render quanta.
export const playbackLead = 0.015

// Only the current slice and its successor need Web Audio buffers. Start
// the next one on the original sample grid, independent of timer jitter.
const stride = 8 * SR
const overlap = SR / 50
const ramp = Float32Array.from({ length: overlap }, (_, i) => clamp((i - 4) / (overlap - 8), 0, 1))
type Stem = {
  data: Float32Array
  dry?: Float32Array
  from: number
  to: number
  delay: number
  gain: GainNode
}
type Prepared = { source: AudioBufferSourceNode; delay: number }

export class PlaybackBuffers {
  private pending: Stem[] = []
  private clips = new Map<Float32Array, { from: number; buffer: AudioBuffer; dry?: Float32Array }>()

  prepare(ctx: BaseAudioContext, stem: Stem, previous: PlaybackBuffers, whole: boolean): Prepared {
    return this.slice(ctx, stem, whole, previous)
  }

  private slice(ctx: BaseAudioContext, stem: Stem, whole: boolean, previous?: PlaybackBuffers): Prepared {
    const { data, from, to, dry, gain, delay } = stem
    const more = !whole && to - from > stride + overlap
    const length = more ? stride + overlap : to - from
    const source = ctx.createBufferSource()
    // Reuse short immutable clips on repeat, including a skipped count-in.
    const first = !!previous
    const old = previous?.clips.get(data)
    if (!more && old && old.dry === dry && old.from === from && old.buffer.length === length)
      source.buffer = old.buffer
    else {
      const buffer = ctx.createBuffer(1, length, SR)
      const pcm = buffer.getChannelData(0)
      copyStem(pcm, data, from, dry)
      // Complementary weights on identical overlapping samples. Leave a few
      // zeroes at both outer edges for the device-rate resampler.
      if (!first) for (let i = 0; i < overlap; i++) pcm[i] *= ramp[i]
      if (more) for (let i = 0; i < overlap; i++) pcm[stride + i] *= 1 - ramp[i]
      source.buffer = buffer
    }
    if (more) this.pending.push({ ...stem, from: from + stride, delay: delay + stride / SR })
    else if (first) this.clips.set(data, { from, buffer: source.buffer, dry })
    source.connect(gain)
    return { source, delay }
  }

  ahead(
    ctx: BaseAudioContext,
    anchor: number,
    stop: number,
    sources: AudioBufferSourceNode[],
    whole = false,
  ) {
    if (!this.pending.length) return
    const horizon = whole ? Infinity : ctx.currentTime - anchor + 3
    let ready: Prepared[] | undefined
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const stem = this.pending[i]
      if (stem.delay > horizon) continue
      this.pending.splice(i, 1)
      ready ??= []
      ready.push(this.slice(ctx, stem, whole))
    }
    if (!ready) return
    const earliest = ctx.currentTime + playbackLead
    for (const { source, delay } of ready) {
      const when = anchor + delay
      const missed = Math.max(0, earliest - when)
      if (missed >= source.buffer!.duration) {
        source.disconnect()
        continue
      }
      source.start(when + missed, missed)
      retainSource(sources, source)
      if (Number.isFinite(stop)) source.stop(stop)
    }
  }
}

export function retainSource(sources: AudioBufferSourceNode[], source: AudioBufferSourceNode) {
  sources.push(source)
  source.onended = () => {
    source.disconnect()
    const index = sources.indexOf(source)
    if (index >= 0) sources.splice(index, 1)
  }
}
