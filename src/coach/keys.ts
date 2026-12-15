import { connect, type Direct } from './direct.ts'
import {
  KeyClock,
  nearby,
  timed,
  ping,
  pong,
  quiet,
  phrase,
  receipt,
  encodePhrase,
  decodePhrase,
  type Phrase,
  type ReceivedPhrase,
} from './keyProtocol.ts'
import { freq, noteName } from '../audio/core.ts'

export const keyNames = ['영문 ♯', '영문 ♭', '계이름 ♯', '계이름 ♭'] as const
export function keyLabel(n: number, style = 0) {
  if (!Number.isFinite(n) || n < 0) return '—'
  n = Math.round(n)
  if (!style) return noteName(n)
  const names = style > 1 ? ['도', '레', '미', '파', '솔', '라', '시'] : ['C', 'D', 'E', 'F', 'G', 'A', 'B']
  const white = [0, 2, 4, 5, 7, 9, 11],
    i = white.indexOf(n % 12),
    flat = style % 2
  const pos = i < 0 ? white.indexOf((n % 12) + (flat ? 1 : -1)) : i
  return names[pos] + (i < 0 ? (flat ? '♭' : '♯') : '') + (Math.floor(n / 12) - 1)
}
let whites = 0
export const keys = Array.from({ length: 88 }, (_, i) => {
  const n = i + 21,
    black = noteName(n).includes('♯')
  return { n, black, left: black ? whites - 0.325 : whites++ }
})
export type KeyStroke = { note: number; velocity: number; start: number; end: number }
export function toPattern(events: KeyStroke[], root: number, bpm: number) {
  const unit = 15000 / bpm
  const sorted = events.filter((v) => v.end > v.start).sort((a, b) => a.start - b.start)
  const tokens: string[] = []
  let head = 0
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i],
      start = Math.round((e.start - sorted[0].start) / unit)
    const next = sorted[i + 1]
    // Select the upper voice for chords. Preserve real gaps between attacks.
    const same = next && Math.round((next.start - sorted[0].start) / unit) === start
    if (same && e.note > next.note) sorted[i + 1] = e
    if (same) continue
    const end = Math.max(
      start + 1,
      Math.round((Math.min(e.end, next?.start ?? Infinity) - sorted[0].start) / unit),
    )
    if (start > head) tokens.push('-:' + (start - head) / 4)
    tokens.push((e.velocity > 100 ? '!' : '') + (e.note - root) + ':' + (end - start) / 4)
    head = end
  }
  return tokens.join(' ')
}
export function strike(ctx: AudioContext, note: number, velocity: number, tuning: number) {
  const t = ctx.currentTime,
    hz = freq(note, tuning)
  const volume = ctx.createGain()
  volume.connect(ctx.destination)
  volume.gain.setValueAtTime(0.00001, t)
  volume.gain.exponentialRampToValueAtTime((velocity / 127) ** 1.25 * 0.17, t + 0.009)
  volume.gain.setTargetAtTime(0, t + 0.014, Math.max(0.4, 1.9 - hz / 2500))
  const oscillators = [1, 2.001, 3.006, 4.014, 5.031].flatMap((mult, i) => {
    if (hz * mult >= ctx.sampleRate * 0.45) return []
    const o = ctx.createOscillator(),
      g = ctx.createGain()
    o.frequency.value = hz * mult
    g.gain.value = [1, 0.43, 0.18, 0.12, 0.06][i]
    g.gain.setTargetAtTime(0, t + 0.015, 2 / (i + 1))
    o.connect(g).connect(volume)
    o.start(t)
    o.stop(t + 9)
    return [o]
  })
  return () => {
    const time = ctx.currentTime
    volume.gain.cancelAndHoldAtTime?.(time)
    volume.gain.setTargetAtTime(0, time, 0.018)
    for (const o of oscillators) o.stop(time + 0.13)
  }
}

export function parseKeyEvent(data: unknown) {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== 2) return
  const [note, velocity] = new Uint8Array(data)
  if (note < 21 || note > 108 || velocity > 127) return
  return { note, velocity }
}

export type LessonCue = { drill: number; root: number; bpm: number }
export function parseLessonCue(data: unknown) {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== 4) return
  const [kind, drill, root, bpm] = new Uint8Array(data)
  if ((kind !== 254 && kind !== 253) || drill >= 8 || root < 36 || root > 84 || bpm < 40 || bpm > 220) return
  return { cue: { drill, root, bpm }, accepted: kind === 253 }
}

export const lessonSignals = [
  '준비',
  '시범 듣기',
  '따라 부르기',
  '조금 느리게',
  '다시 한 번',
  '내 차례 완료',
  '잠깐 멈춤',
  '수업 마침',
]

type KeyHooks = {
  receive: (n: number, velocity: number, when?: number) => void
  reset: () => void
  state: (text: string) => void
  latency: (ms: number) => void
  cue: (label: string, bpm: number) => void
  phrase: (delivery: ReceivedPhrase) => void
  delivered: () => void
}

// Version 2 is opt-in on *both* codes. Older endpoints still receive only the
// original 2/3/4-byte music events. Classroom audio and video use another channel.
export class KeyLink {
  private peer: Direct
  private hooks: KeyHooks
  private offered = false
  private closed = false
  private timer?: number
  private paused = false
  private lastReply = 0
  private clock = new KeyClock()
  private serial = 0
  private received = 0
  private latestAck = 0
  private anchor?: number
  private since = 0
  enhanced = false
  get open() {
    return !this.closed && !this.paused && this.peer.open
  }
  onlesson?: (data: LessonCue, accepted: boolean, at?: number) => void
  onstop?: () => void
  constructor(hooks: KeyHooks) {
    this.hooks = hooks
    this.peer = connect({
      open: () => {
        if (!this.enhanced) return hooks.state('건반 연결됨')
        this.lastReply = performance.now()
        hooks.state('건반 연결됨')
        this.probe(0)
      },
      lost: () => this.lost(),
      interrupted: () => this.interrupt(),
      data: (data) => this.read(data),
    })
  }
  private lost() {
    if (this.closed) return
    this.close()
    this.hooks.state('건반 연결 종료')
  }
  private interrupt() {
    if (this.closed || this.paused) return
    if (!this.peer.open || !this.enhanced) return this.lost()
    this.paused = true
    this.clock = new KeyClock()
    this.anchor = undefined
    this.onstop?.()
    this.hooks.reset()
    this.hooks.state('건반 연결 확인 중')
  }
  private probe(i: number) {
    if (this.closed) return
    const now = performance.now()
    if (now - this.lastReply > 10000) return this.lost()
    if (now - this.lastReply > 3200) this.interrupt()
    this.peer.send(this.clock.request(now))
    if (!this.closed)
      this.timer = window.setTimeout(() => this.probe(i + 1), i < 4 || this.paused ? 250 : 1000)
  }
  private write(data: Uint8Array<ArrayBuffer>) {
    if (!this.open) return false
    if (this.peer.send(data)) return true
    this.interrupt()
    return false
  }
  private read(data: unknown) {
    if (this.closed || !(data instanceof ArrayBuffer)) return
    const now = performance.now(),
      view = new DataView(data),
      size = view.byteLength
    if (!size) return
    const tag = view.getUint8(0)
    if (this.enhanced) {
      if (tag === ping && size === 5) {
        this.peer.send(timed([pong], view.getUint32(1), now, performance.now()))
        return
      }
      if (tag === pong) {
        const best = this.clock.reply(view, now)
        if (best) {
          if (this.paused) {
            if (!this.peer.send(Uint8Array.of(quiet, 0))) return
            this.since = now
            this.paused = false
            this.hooks.state('건반 연결됨')
          }
          this.lastReply = now
          this.hooks.latency(best.travel)
        }
        return
      }
      if (this.paused) return
      if (tag === quiet && size === 2 && view.getUint8(1) === 0) {
        this.onstop?.()
        this.hooks.reset()
        return
      }
      if (tag === phrase) {
        const message = decodePhrase(view)
        if (!message || message.id <= this.received) return
        this.received = message.id
        this.hooks.phrase(message)
        this.write(timed([receipt], message.id))
        return
      }
      if (
        tag === receipt &&
        size === 5 &&
        this.serial > this.latestAck &&
        view.getUint32(1) === this.serial
      ) {
        this.latestAck = this.serial
        this.hooks.delivered()
        return
      }
      if (size === 6) {
        const event = parseKeyEvent(data.slice(0, 2))
        if (!event) return
        const tick = view.getUint32(2)
        const time = this.clock.local(tick, now)
        if (time != null && (time < this.since || time < now - 1800 || time > now + 800)) {
          if (!event.velocity) this.hooks.receive(event.note, 0)
          return
        }
        // Keep one reference per uninterrupted performance, even if a new
        // RTT minimum changes the offset estimate between note-on and -off.
        this.anchor ??= (time ?? now) - tick
        const when = nearby(tick, now - this.anchor) + this.anchor
        this.hooks.receive(event.note, event.velocity, when)
        return
      }
    }
    if (size === 3) {
      const [kind, i, bpm] = new Uint8Array(data)
      if (kind === 255 && i < lessonSignals.length && bpm >= 40 && bpm <= 220) {
        if (i >= 6) this.onstop?.()
        this.hooks.cue(lessonSignals[i], bpm)
      }
      return
    }
    const scheduled = this.enhanced && tag === 253 && size === 8
    const lesson = parseLessonCue(scheduled ? data.slice(0, 4) : data)
    if (lesson) {
      const start = scheduled ? this.clock.local(view.getUint32(4), now) : undefined
      if (scheduled && (start == null || start - now < 20 || start - now > 3000)) {
        this.cue(6, lesson.cue.bpm)
        return
      }
      this.onlesson?.(lesson.cue, lesson.accepted, start)
      return
    }
    const event = parseKeyEvent(data)
    if (event) this.hooks.receive(event.note, event.velocity)
  }
  deadline() {
    const now = performance.now(),
      best = this.clock.best(now)
    if (this.enhanced && best) return Math.round(now + Math.min(2300, 420 + best.travel * 1.2))
  }
  lesson({ drill, root, bpm }: LessonCue, accepted = false, start?: number) {
    const fields = [accepted ? 253 : 254, drill, root, bpm]
    const packet = Uint8Array.from(fields)
    const valid = parseLessonCue(packet.buffer)?.cue
    if (!valid || valid.drill !== drill || valid.root !== root || valid.bpm !== bpm) return false
    if (this.enhanced && accepted) return start != null && this.write(timed(fields, start))
    return this.write(packet)
  }
  share(pattern: Phrase) {
    if (!this.enhanced || !this.open) return false
    const bytes = encodePhrase(pattern, this.serial + 1)
    this.serial++
    return this.write(bytes)
  }
  cue(i: number, bpm: number) {
    if (this.open && lessonSignals[i] && bpm >= 40 && bpm <= 220) {
      if (i >= 6) this.onstop?.()
      this.write(Uint8Array.of(255, i, bpm))
    }
  }
  send(n: number, v: number, when = performance.now()) {
    this.write(this.enhanced ? timed([n, v], when) : Uint8Array.of(n, v))
  }
  async exchange(input: string) {
    let remote: RTCSessionDescriptionInit | undefined
    if (input.trim()) {
      const text = input.trim()
      if (text.length > 32000 || !text.startsWith('음표1-')) throw Error('상대의 건반 코드를 확인하세요.')
      const description = JSON.parse(atob(text.slice(4)))
      const type = this.offered ? 'answer' : 'offer'
      const lines =
        typeof description.sdp === 'string'
          ? description.sdp.split(/\r?\n/).filter((l: string) => l.startsWith('m='))
          : []
      if (description.type !== type || lines.length !== 1 || !lines[0].startsWith('m=application '))
        throw Error('건반 채널에 맞는 코드가 아닙니다.')
      remote = { type, sdp: description.sdp }
      this.enhanced = description.keyboard === 2
    }
    const local = await this.peer.exchange(remote)
    this.offered = local?.type === 'offer'
    return local
      ? '음표1-' + btoa(JSON.stringify({ ...local, keyboard: this.offered || this.enhanced ? 2 : undefined }))
      : ''
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timer)
    this.onstop?.()
    this.peer.close()
  }
}
