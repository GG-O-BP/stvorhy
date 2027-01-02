import { SR, type Song, type Segment } from '../../audio/core.ts'
import { copyStem } from '../../audio/mix.ts'
import { playbackLead } from '../../audio/playback.ts'
import type { PrivateCues } from '../../audio/stageSound.ts'
import { barJump, type Launched, type StageAction } from './stage.ts'
type Mix = keyof Launched['mix']
type Scheduled = { when: number; nodes: AudioBufferSourceNode[]; target: number }
// Only the concert playback path uses this scheduler. Each stem is rounded on
// the same absolute sample grid. A jump does not reset the Studio audio clock.
export class StageTransport {
  private ctx: AudioContext
  private state: Launched
  private cues: PrivateCues
  private buffers: { buffer: AudioBuffer; start: number; gain: GainNode }[] = []
  private end: number
  private live: Scheduled
  private next?: Scheduled
  private click: number
  private lastClick: number
  anchor: number
  private epoch: number
  private beat: number
  private song: Song
  constructor(
    ctx: AudioContext,
    song: Song,
    range: Segment,
    offset: number,
    stage: Launched,
    levels: Launched['mix'],
    gains: Partial<Record<Mix, GainNode>>,
    cues: PrivateCues,
    start: number,
    count: number,
  ) {
    this.ctx = ctx
    this.state = stage
    this.cues = cues
    this.end = range[1]
    this.song = song
    this.epoch = start
    this.beat = 60 / stage.plan.bpm
    this.lastClick = -count
    const stem = (key: Mix, data?: Float32Array, off = 0) => {
      if (!data || (stage.safe && key !== 'backing')) return
      const first = Math.max(0, Math.round((range[0] - off) * SR)),
        last = Math.min(data.length, Math.round((range[1] - off) * SR))
      if (last <= first) return
      const buffer = ctx.createBuffer(1, last - first, SR)
      copyStem(buffer.getChannelData(0), data, first, key === 'reverb' ? song.guide?.samples : undefined)
      const gain = (gains[key] = ctx.createGain())
      gain.gain.value = levels[key] ?? 0
      gain.connect(ctx.destination)
      this.buffers.push({ buffer, start: off + first / SR, gain })
    }
    stem('backing', song.backing, offset)
    stem('guide', song.guide?.samples, song.guide?.start)
    stem('duet', song.duet?.samples, song.duet?.start)
    stem('reverb', song.wetGuide, song.guide?.start)
    stem('bgv', song.bgv, song.guide?.start)
    stem('student', song.student?.samples, song.student?.start)
    this.click = ctx.currentTime + playbackLead
    this.anchor = this.click + this.beat * count
    this.live = this.launch(start, this.anchor)
    this.prompt(start, this.anchor)
  }
  private prompt(start: number, anchor: number) {
    if (!this.cues.active) return
    const { plan, teacher } = this.state
    const items = this.song.lyrics?.cues ?? []
    const i = items.findIndex((v) => v.t >= start - 0.001 && v.t < this.end)
    const goal = i < 0 ? start : items[i].t
    const until = Math.min(this.end, goal + 1.5, items[i + 1]?.t ?? Infinity)
    // Use actual local audio, never route speech synthesis to system speakers.
    const guide = this.song.guide
    if (plan.word && guide) this.cues.word(this.ctx, anchor + goal - start, guide, goal, until)
    if (teacher) {
      const from = Math.max(start, teacher.start)
      this.cues.word(
        this.ctx,
        anchor + Math.max(0, from - start),
        teacher,
        from,
        Math.min(this.end, from + 3),
      )
    }
  }
  private launch(target: number, when: number) {
    const nodes = this.buffers.flatMap(({ buffer, gain, start }) => {
      if (target - start >= buffer.duration || start >= this.end) return []
      const source = this.ctx.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      source.start(when + Math.max(0, start - target), Math.max(0, target - start))
      source.stop(when + this.end - target)
      return [source]
    })
    return { nodes, when, target }
  }
  private stop(list?: Scheduled) {
    for (const node of list?.nodes ?? []) {
      try {
        node.stop()
      } catch {}
      node.disconnect()
    }
  }
  cancel() {
    if (!this.next || this.next.when <= this.ctx.currentTime + 0.005) return false
    this.stop(this.next)
    for (const node of this.live.nodes) node.stop(this.live.when + this.end - this.live.target)
    this.next = undefined
    this.state.pending = undefined
    return true
  }
  queue(action: StageAction) {
    if (this.next && !this.cancel()) return false
    const now = this.ctx.currentTime
    const move = barJump(
      this.state.bars,
      this.state.plan,
      action,
      this.epoch + Math.max(0, now - this.anchor),
    )
    if (!move) return false
    const when = this.anchor + move.at - this.epoch
    if (when < now + 0.02) return false
    this.next = action === 'wait' ? { when, nodes: [], target: move.target } : this.launch(move.target, when)
    for (const node of this.live.nodes) node.stop(when)
    this.state.pending = move
    return true
  }
  tick(now: number, delay: number) {
    const pending = this.state.pending
    const until = Math.min(now + 0.1, this.next?.when ?? Infinity, this.anchor + this.end - this.epoch)
    while (this.click < until - 0.0001) {
      if (this.click >= now - 0.04 && (this.lastClick < 0 || this.state.plan.click)) {
        this.cues.click(this.ctx, this.click, this.lastClick % this.state.plan.beats === 0)
      }
      this.lastClick++
      this.click += this.beat
    }
    if (!pending || !this.next || now < this.next.when + delay) return
    this.cues.mute()
    this.stop(this.live)
    this.live = this.next
    this.epoch = this.live.target
    this.anchor = this.live.when
    this.next = undefined
    this.state.pending = undefined
    this.lastClick = 0
    this.click = this.anchor
    if (pending.action !== 'wait') this.prompt(this.epoch, this.anchor)
    return { when: this.anchor, target: this.epoch, wait: pending.action === 'wait' }
  }
  get clock() {
    return this.ctx
  }
  get bpm() {
    return this.state.plan.bpm
  }
  close() {
    this.stop(this.next)
    this.stop(this.live)
    this.state.pending = undefined
    this.cues.mute()
    for (const x of this.buffers) x.gain.disconnect()
  }
}
