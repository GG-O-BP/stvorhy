import { ClassClock } from './classLink.ts'
import type { Pattern } from './book.ts'
import { parseBeat, patternDefault, sequence } from './piano.ts'

// All times are unsigned, big-endian, low 32 bits of a monotonic millisecond clock.
// Wrap differences around the nearest epoch. No device ID or wall time is needed.
export const ping = 250,
  pong = 249,
  phrase = 248,
  quiet = 247,
  receipt = 246
export const nearby = (tick: number, now: number) => Math.round(now) + ((tick - Math.round(now)) | 0)
export function timed(prefix: number[], ...times: number[]) {
  const bytes = new Uint8Array(prefix.length + 4 * times.length)
  bytes.set(prefix)
  const v = new DataView(bytes.buffer)
  times.forEach((t, i) => v.setUint32(prefix.length + 4 * i, Math.round(t)))
  return bytes
}

export class KeyClock {
  private pending = new Set<number>()
  private clock = new ClassClock()
  request(now: number) {
    const sent = Math.round(now)
    for (const t of this.pending) if (sent - t > 1500) this.pending.delete(t)
    this.pending.add(sent)
    return timed([ping], sent)
  }
  reply(data: DataView, at: number) {
    if (data.byteLength !== 13 || data.getUint8(0) !== pong) return
    const now = Math.round(at),
      sent = nearby(data.getUint32(1), now)
    if (!this.pending.delete(sent) || now - sent > 1500 || now < sent) return
    const received = nearby(data.getUint32(5), sent),
      returned = nearby(data.getUint32(9), received)
    const processing = returned - received
    if (processing < 0 || processing > now - sent + 1) return
    // Discount the far end's processing time from travel and the midpoint.
    this.clock.sample(Math.min(sent + processing, now), returned, now)
    return this.best(now)
  }
  best(now: number) {
    return this.clock.best(Math.round(now))
  }
  local(tick: number, now: number) {
    const sample = this.best(now)
    if (sample) return nearby(tick, now + sample.offset) - sample.offset
  }
}

// The wire format represents exactly one pass. The only editable text on
// the sender that may cross the link is a validated sequence of beats, encoded
// numerically. Do not extend this with generic JSON or saved Pattern objects.
const maxBeats = 960
const validHeader = (id: number, root: number, bpm: number) =>
  Number.isInteger(id) &&
  id > 0 &&
  id <= 0xffffffff &&
  Number.isInteger(root) &&
  root >= 21 &&
  root <= 108 &&
  Number.isInteger(bpm) &&
  bpm >= 40 &&
  bpm <= 220
export type Phrase = Pick<Pattern, 'root' | 'score' | 'bpm'>
export function encodePhrase({ root, score, bpm }: Phrase, id: number) {
  if (!validHeader(id, root, bpm)) throw Error('시작 음과 정수 BPM을 확인하세요.')
  const beats = score.trim().split(/\s+/)
  if (beats.length > maxBeats) throw Error('한 번에 음과 쉼을 합쳐 960개까지 보낼 수 있습니다.')
  sequence({ ...patternDefault, root, score, bpm })
  const bytes = new Uint8Array(7 + beats.length * 4)
  bytes.set(timed([phrase], id))
  bytes.set([root, bpm], 5)
  const view = new DataView(bytes.buffer)
  beats.forEach((token, i) => {
    const { length, offset, accent } = parseBeat(token)
    const ticks = Math.round(length * 1000)
    if (ticks / 1000 !== length) throw Error('보낼 음형의 박수는 소수점 셋째 자리까지 적어 주세요.')
    const pitch = offset == null ? 0 : root + offset
    view.setUint32(7 + 4 * i, ((pitch | (accent && pitch ? 128 : 0)) << 24) | ticks)
  })
  return bytes
}
export function decodePhrase(data: DataView) {
  if (
    data.byteLength < 11 ||
    data.byteLength > 7 + maxBeats * 4 ||
    (data.byteLength - 7) % 4 ||
    data.getUint8(0) !== phrase
  )
    return
  const id = data.getUint32(1),
    root = data.getUint8(5),
    bpm = data.getUint8(6)
  if (!validHeader(id, root, bpm)) return
  const tokens: string[] = []
  for (let i = 7; i < data.byteLength; i += 4) {
    const code = data.getUint8(i),
      pitch = code & 127,
      length = (data.getUint32(i) & 0xffffff) / 1000
    if ((code && (pitch < 21 || pitch > 108)) || length < 0.125) return
    tokens.push((code & 128 ? '!' : '') + (pitch ? pitch - root : '-') + (length === 1 ? '' : ':' + length))
  }
  const pattern = { root, bpm, score: tokens.join(' ') }
  try {
    const tones = sequence({ ...patternDefault, ...pattern })
    return { id, pattern, tones }
  } catch {
    return
  }
}
export type ReceivedPhrase = NonNullable<ReturnType<typeof decodePhrase>>
