import { SR, type Segment, type Track, clamp } from '../../audio/core.ts'
import { wave } from '../../audio/mix.ts'
import { shiftedExcerpt } from './alignment.ts'
import { combine } from '../ensemble.ts'
import { realign } from '../tools/arrange.ts'
export type Ticket = {
  id: string
  rev: string
  part: string
  key: number
  bpm: number
  tempo: number
  range: Segment
  beat: number
}
export type Parcel = { kind: 'guide' | 'answer'; ticket: Ticket; mix: boolean; pcm: Float32Array }
const message = 'Stvorhy · duet/1'
const length = (x: Ticket) => Math.round(x.range[1] * SR) - Math.round(x.range[0] * SR)
const text = (x: unknown) => typeof x === 'string' && x.trim().length > 0 && x.length <= 80
export function validTicket(x: Ticket) {
  return (
    !!x &&
    typeof x.id === 'string' &&
    /^[a-f0-9-]{36}$/.test(x.id) &&
    text(x.rev) &&
    text(x.part) &&
    [x.key, x.bpm, x.tempo, x.beat].every(Number.isFinite) &&
    Math.abs(x.key) <= 48 &&
    x.bpm >= 40 &&
    x.bpm <= 220 &&
    x.tempo >= 0.125 &&
    x.tempo <= 4 &&
    Array.isArray(x.range) &&
    x.range.length === 2 &&
    x.range.every(Number.isFinite) &&
    x.range[0] >= 0 &&
    x.range[1] <= 86400 &&
    length(x) >= 0.25 * SR &&
    length(x) <= 600 * SR &&
    x.beat >= 0 &&
    x.beat <= Math.min(x.range[1] - x.range[0], (length(x) + 1) / SR)
  )
}
export function readTicket(raw?: string) {
  try {
    const x: Ticket = JSON.parse(raw ?? '')
    if (validTicket(x)) return clean(x)
  } catch {
    /* not a ticket */
  }
}
function clean({ id, rev, part, key, bpm, tempo, range, beat }: Ticket): Ticket {
  return { id, rev, part, key, bpm, tempo, range: [...range], beat }
}
export const compatible = (a: Ticket, b: Ticket) =>
  validTicket(a) && validTicket(b) && JSON.stringify(clean(a)) === JSON.stringify(clean(b))
export function clipPart(t: Track, x: Ticket, reply = false) {
  if (!validTicket(x)) throw Error(message)
  const samples = shiftedExcerpt(t.samples, t.start, reply ? [0, length(x) / SR] : x.range)
  if (!samples.some((v) => Math.abs(v) > 1e-5)) throw Error('∅')
  return samples
}
export async function encodeDuet(p: Parcel, consent: boolean) {
  if (!consent || !validTicket(p.ticket) || p.pcm.length !== length(p.ticket)) throw Error(message)
  const { zipSync } = await import('fflate')
  const meta = {
    version: 'duet/1',
    kind: p.kind,
    ticket: clean(p.ticket),
    mix: p.kind === 'answer' && p.mix === true,
  }
  return zipSync(
    { 'duet.json': new TextEncoder().encode(JSON.stringify(meta)), [p.kind + '.wav']: wave(p.pcm) },
    { level: 0 },
  )
}
export async function decodeDuet(data: Uint8Array): Promise<Parcel> {
  if (data.length > 54e6) throw Error(message)
  const { unzipSync } = await import('fflate')
  const names = new Set<string>()
  const files = unzipSync(data, {
    filter: (e) => {
      if (
        names.has(e.name) ||
        !['guide.wav', 'answer.wav', 'duet.json'].includes(e.name) ||
        e.compression !== 0 ||
        e.originalSize !== e.size ||
        e.originalSize > (e.name.endsWith('.json') ? 2048 : 53e6)
      )
        throw Error(message)
      names.add(e.name)
      return true
    },
  })
  if (names.size !== 2 || !names.has('duet.json')) throw Error(message)
  const { version, kind, ticket, mix } = JSON.parse(new TextDecoder().decode(files['duet.json']))
  const raw = files[kind + '.wav']
  if (
    version !== 'duet/1' ||
    (kind !== 'guide' && kind !== 'answer') ||
    typeof mix !== 'boolean' ||
    !validTicket(ticket) ||
    !raw ||
    raw.length !== length(ticket) * 2 + 44
  )
    throw Error(message)
  const v = new DataView(raw.buffer, raw.byteOffset, raw.length)
  if (
    v.getUint32(0) !== 0x52494646 ||
    v.getUint32(4, true) !== raw.length - 8 ||
    v.getUint32(8) !== 0x57415645 ||
    v.getUint32(12) !== 0x666d7420 ||
    v.getUint32(16, true) !== 16 ||
    v.getUint16(20, true) !== 1 ||
    v.getUint16(22, true) !== 1 ||
    v.getUint32(24, true) !== SR ||
    v.getUint32(28, true) !== 2 * SR ||
    v.getUint16(32, true) !== 2 ||
    v.getUint16(34, true) !== 16 ||
    v.getUint32(36) !== 0x64617461 ||
    v.getUint32(40, true) !== raw.length - 44
  )
    throw Error(message)
  const pcm = Float32Array.from({ length: length(ticket) }, (_, i) => v.getInt16(44 + i * 2, true) / 32768)
  return { kind, ticket: clean(ticket), mix: kind === 'answer' && mix, pcm }
}
export function anchorPair(x: Ticket): Segment {
  const d = length(x) / SR,
    beat = clamp(x.beat, 0, d)
  return beat < d / 2 ? [beat, d] : [0, beat]
}
export function relativeTempo(base: Segment, reply: Segment, d: number) {
  const [a, b] = base,
    [x, y] = reply
  if (
    ![a, b, x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= d + 1e-6) ||
    b - a < 0.025 - 1e-9 ||
    y - x < 0.025 - 1e-9
  )
    return
  const speed = (y - x) / (b - a)
  if (speed >= 0.9 - 1e-9 && speed <= 1.1 + 1e-9) return speed
}
export async function lineUp(p: Parcel, t: Ticket, base: Segment, reply: Segment) {
  if (p.kind !== 'answer' || !compatible(t, p.ticket) || length(t) !== p.pcm.length) throw Error(message)
  const [a] = base,
    [x] = reply,
    d = length(t) / SR
  const speed = relativeTempo(base, reply, d)
  if (!speed) throw Error('0.90–1.10×')
  const first = clamp(a - x / speed, 0, d)
  const last = clamp(a + (d - x) / speed, 0, d)
  if (Math.abs(speed - 1) < 1e-6) return shiftedExcerpt(p.pcm, a - x, [0, d])
  return (
    await realign(
      p.pcm,
      [first, last].map((bar) => ({ bar, audio: clamp(x + (bar - a) * speed, 0, d) })),
      d,
    )
  ).slice(0, length(t))
}
export type PartClip = { samples: Float32Array; consent: boolean }
export function mixParts(parts: PartClip[], send = false) {
  if (
    !parts.length ||
    parts.some((x) => x.samples.length !== parts[0].samples.length || (send && !x.consent))
  )
    return
  return combine(
    parts.map(({ samples }) => ({ samples, start: 0, gain: 1 / Math.sqrt(parts.length) })),
    parts[0].samples.length / SR,
  ).subarray(0, parts[0].samples.length)
}
