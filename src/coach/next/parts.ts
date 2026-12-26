import { protect, unprotect } from '../tools/protect.ts'
import { validate, validLibrary, type PortableSong, type Archive, type ArchiveIndex } from '../transfer.ts'
import { isModel } from '../book.ts'

export const MiB = 1024 * 1024
const maxVolume = 128 * MiB,
  maxCount = 4096,
  maxBytes = 16 * 1024 * MiB,
  maxManifest = 128 * MiB
const header = 64,
  serial = new TextEncoder(),
  decode = new TextDecoder('utf-8', { fatal: true })
export type Bundle = { archive: Archive; library: PortableSong[] }
type Plan = { batch: string; count: number; encrypted: boolean; bytes: number }
export type Series = Plan & { volume: number; body: Blob }
type Member = Plan & { index: number; length: number; part: Blob; prefix: Uint8Array }
function invalid(): never {
  throw Error('STVP')
}
export function checked(bundle: Bundle) {
  const archive = validate(bundle.archive)
  if (archive.mode !== '백업' || !validLibrary(bundle.library)) invalid()
  checkLinks(archive)
  return bundle
}
export function checkLinks({ assets, book, entries }: ArchiveIndex) {
  const files = new Map(assets)
  const tasks = new Set<string>()
  const takes = new Map(entries.map((e) => [e.summary.id, e.summary]))
  const hasFile = (id: string, type: string) => {
    const value = files.get(id)
    return value instanceof Blob && value.size > 0 && value.type.startsWith(type)
  }
  for (const t of book.tasks) {
    const lesson = files.get(t.id)
    if (
      !lesson ||
      lesson instanceof Blob ||
      tasks.has(t.id) ||
      (lesson.song.uid && lesson.song.uid !== t.source)
    )
      invalid()
    if (t.paper && !book.sheets.some((x) => x.id === t.paper && x.source === t.source)) invalid()
    if (t.demo && (!isModel(takes.get(t.demo)) || takes.get(t.demo)?.source !== t.source)) invalid()
    if (t.clip && !hasFile(t.clip.id, t.clip.type + '/')) invalid()
    tasks.add(t.id)
  }
  for (const f of book.sheets) if (!hasFile(f.id, 'application/pdf')) invalid()
  for (const row of book.comments) if (row.media && !hasFile(row.id, row.media + '/')) invalid()
}

// Binary attachments remain sliceable blobs. Only one output volume needs
// to be read into a contiguous ArrayBuffer for save or password protection.
export function planParts(bundle: Bundle, encrypted: boolean, maxMiB: number): Series {
  const volume = maxMiB * MiB - 2 * header - (encrypted ? 48 : 32)
  if (!Number.isInteger(maxMiB) || volume < 1 || volume > maxVolume) invalid()
  const body = new Blob(binaryParts(checked(bundle)))
  const count = Math.ceil(body.size / volume)
  if (count > maxCount || body.size > maxBytes) invalid()
  return { batch: crypto.randomUUID(), count, encrypted, bytes: body.size, volume, body }
}
// Keep each attachment separate so a song file can share identical audio
// between library and lesson snapshots, even if the metadata changed.
export function binaryParts(data: unknown): BlobPart[] {
  const attachments: BlobPart[] = [],
    used = new Map<Blob | Float32Array, number>()
  let bytes = 0
  const meta = serial.encode(
    JSON.stringify(data, (_, value) => {
      if (!(value instanceof Float32Array || value instanceof Blob)) return value
      const previous = used.get(value)
      if (previous != null) return { binaryPart: previous }
      const i = attachments.length
      used.set(value, i)
      const len = value instanceof Blob ? value.size : value.byteLength
      bytes += len
      if (bytes > maxBytes) invalid()
      attachments.push(value as BlobPart)
      return { binaryPart: i, bytes: len, type: value instanceof Blob ? value.type : 'pcm' }
    }),
  )
  if (meta.length > maxManifest) invalid()
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, meta.length)
  return [new Blob([size, meta]), ...attachments]
}
function prefix(info: Plan, index: number, length: number) {
  const out = new Uint8Array(header),
    view = new DataView(out.buffer)
  out.set(serial.encode('STVP'))
  out[4] = 1
  out[5] = info.encrypted ? 1 : 0
  out.set(serial.encode(info.batch), 6)
  view.setUint32(44, index)
  view.setUint32(48, info.count)
  view.setUint32(52, length)
  view.setFloat64(56, info.bytes)
  return out
}
export function partFilename(info: Plan, index: number) {
  return (
    'Stvorhy-' +
    info.batch.slice(0, 8) +
    '-' +
    String(index + 1).padStart(3, '0') +
    '-' +
    info.count +
    (info.encrypted ? '.stvp1' : '.stvp')
  )
}
export async function makePart(info: Series, index: number, pass?: string) {
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= info.count ||
    (info.encrypted ? !pass || pass.length < 8 : pass != null)
  )
    invalid()
  const slice = info.body.slice(index * info.volume, (index + 1) * info.volume)
  const head = prefix(info, index, slice.size)
  const input = new Uint8Array(await new Blob([head, slice]).arrayBuffer())
  if (info.encrypted) {
    const payload = await protect(input, pass!)
    const result = new Uint8Array(header + payload.byteLength)
    result.set(head)
    result.set(payload, header)
    return result
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  const result = new Uint8Array(header + 32 + input.byteLength)
  result.set(head)
  result.set(hash, header)
  result.set(input, header + 32)
  return result
}
async function identify(part: Blob): Promise<Member> {
  if (!part || part.size < header * 2 + 32 || part.size > maxVolume) invalid()
  const pre = new Uint8Array(await part.slice(0, header).arrayBuffer()),
    v = new DataView(pre.buffer)
  if (decode.decode(pre.subarray(0, 4)) !== 'STVP' || pre[4] !== 1 || pre[5] > 1) invalid()
  const batch = decode.decode(pre.subarray(6, 42)),
    encrypted = !!pre[5],
    index = v.getUint32(44),
    count = v.getUint32(48),
    length = v.getUint32(52),
    bytes = v.getFloat64(56)
  if (
    !/^[a-f0-9-]{36}$/i.test(batch) ||
    !(count > 0 && count <= maxCount && index < count) ||
    !Number.isSafeInteger(bytes) ||
    bytes < length ||
    bytes > maxBytes ||
    !length ||
    part.size !== 2 * header + length + (encrypted ? 48 : 32)
  )
    invalid()
  return { batch, encrypted, index, count, length, bytes, part, prefix: pre }
}
export async function inspectParts(parts: Blob[]) {
  if (!parts.length || parts.length > maxCount) invalid()
  const rows = new Map<number, Member>()
  let first: Member | undefined,
    sum = 0
  for (const part of parts) {
    const row = await identify(part)
    first ??= row
    if (
      first.batch !== row.batch ||
      first.encrypted !== row.encrypted ||
      first.count !== row.count ||
      first.bytes !== row.bytes ||
      rows.has(row.index)
    )
      invalid()
    rows.set(row.index, row)
    sum += row.length
  }
  const missing = Array.from({ length: first!.count }, (_, i) => i)
    .filter((i) => !rows.has(i))
    .map((i) => i + 1)
  if (sum > first!.bytes || (!missing.length && sum !== first!.bytes)) invalid()
  return { rows, missing, count: first!.count, encrypted: first!.encrypted }
}
async function openPart(row: Member, pass?: string) {
  const { part, prefix, encrypted } = row
  const raw = new Uint8Array(await part.slice(header).arrayBuffer())
  const data = encrypted ? await unprotect(raw, pass!) : raw.subarray(32)
  if (!encrypted) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    if (!hash.every((v, i) => raw[i] === v)) invalid()
  }
  if (data.length !== header + row.length || !prefix.every((v, i) => data[i] === v)) invalid()
  return new Blob([data.subarray(header)])
}

export async function parseBody(body: Blob) {
  const len = new DataView(await body.slice(0, 4).arrayBuffer()).getUint32(0)
  if (!len || len > maxManifest || 4 + len > body.size) invalid()
  let pos = 4 + len
  const meta = JSON.parse(decode.decode(await body.slice(4, pos).arrayBuffer()), (k, v) => {
    if (['__proto__', 'prototype', 'constructor'].includes(k)) invalid()
    return v
  })
  const values: (Blob | Float32Array)[] = []
  // JSON metadata is traversed in the same order as the writer. References
  // may only point to an attachment that was already consumed.
  const revive = async (value: unknown, depth = 0): Promise<unknown> => {
    if (!value || typeof value !== 'object') return value
    if (depth > 80) invalid()
    const obj = value as Record<string, unknown>
    if (Object.hasOwn(obj, 'binaryPart')) {
      const { binaryPart: i, type, bytes } = obj
      if (typeof i !== 'number' || !Number.isSafeInteger(i) || i < 0) invalid()
      if (bytes == null && Object.keys(obj).length === 1) {
        if (i >= values.length) invalid()
        return values[i]
      }
      if (
        i !== values.length ||
        typeof type !== 'string' ||
        typeof bytes !== 'number' ||
        !Number.isSafeInteger(bytes) ||
        bytes < 0 ||
        bytes > body.size - pos ||
        type.length > 200
      )
        invalid()
      const b = body.slice(pos, pos + bytes, type === 'pcm' ? '' : type)
      pos += bytes
      const out = type === 'pcm' ? new Float32Array(await b.arrayBuffer()) : b
      values.push(out)
      return out
    }
    for (const k of Object.keys(obj))
      if (obj[k] && typeof obj[k] === 'object') obj[k] = await revive(obj[k], depth + 1)
    return obj
  }
  const data = await revive(meta)
  if (pos !== body.size) invalid()
  return data
}
export async function openParts(parts: Blob[], pass?: string, progress?: (n: number) => void) {
  const { rows, missing, count, encrypted } = await inspectParts(parts)
  if (missing.length || (encrypted ? !pass : pass != null)) invalid()
  const blocks: Blob[] = []
  for (let i = 0; i < count; i++) {
    progress?.(i)
    blocks.push(await openPart(rows.get(i)!, pass))
  }
  progress?.(count)
  return checked((await parseBody(new Blob(blocks))) as Bundle)
}
