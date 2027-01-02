import { blockSize, type Codec, type Encoding } from './song-codec.ts'
import { analysisLanes } from './audio/capacity.ts'
import { binaryParts, MiB, parseBody } from './coach/next/parts.ts'

// STVS = magic/version, big-endian index length, SHA-256 of the index,
// JSON index, then unique binary blocks in index order. Records contain
// library songs, takes, assignment snapshots and finally the lesson index.
// V2 allows Rice-coded partitions and optional library backgrounds.
// V1 uses the same directory and only fixed-width DPA partitions.
const magic = new TextEncoder().encode('STVS\x02')
const header = magic.length + 4 + 32
// Bound both the number of simultaneous worker requests and the amount of
// decoded PCM in transit. Avoid a second WASM instance on small devices.
const device = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined
// All buffers are transferable. These jobs don't require shared memory.
const lanes = analysisLanes(
  device?.hardwareConcurrency ?? 1,
  device?.deviceMemory,
  true,
  /Android|Mobile/.test(device?.userAgent ?? ''),
)
const maxIndex = 8 * MiB
const maxSize = 16 * 1024 * MiB
type Block = [stored: number, expanded: number, sha256: string, encoding: Encoding]
type Index = { names: string[]; takes: number; records: number[][]; blocks: Block[] }
function invalid(): never {
  throw Error('STVS')
}
async function digest(input: Blob | Uint8Array<ArrayBuffer>) {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', input instanceof Blob ? await input.arrayBuffer() : input),
  )
}
const hex = (bytes: Uint8Array) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('')

// A decoded lesson includes the guide and backing as heard at recording time.
// Share byte-identical blocks, but preserve different keys, timing and edits.
export async function writeSongFile(
  names: string[],
  takes: number,
  rows: AsyncIterable<unknown>,
  signal: AbortSignal,
  codec: Codec,
) {
  const index: Index = { names, takes, records: [], blocks: [] }
  const data: Blob[] = []
  const ids = new Map<string, number>()
  async function prepare(part: Float32Array | Blob, start: number, end: number) {
    const bytes =
      part instanceof Blob
        ? new Uint8Array(await part.slice(start, end).arrayBuffer())
        : new Uint8Array(part.buffer, part.byteOffset + start, end - start).slice()
    return { bytes, hash: hex(await digest(bytes)) }
  }
  let size = 0
  for await (const row of rows) {
    signal.throwIfAborted()
    const record: number[] = []
    for (const part of binaryParts(row)) {
      const pcm = part instanceof Float32Array
      const source = pcm || part instanceof Blob ? part : invalid()
      const length = source instanceof Blob ? source.size : source.byteLength
      size += length
      if (size > maxSize) invalid()
      for (let offset = 0; offset < length; offset += lanes * blockSize) {
        signal.throwIfAborted()
        const batch = []
        for (let i = offset; i < length && i < offset + lanes * blockSize; i += blockSize) {
          batch.push(prepare(source, i, Math.min(length, i + blockSize)))
        }
        // Reserve IDs in record order, even if hashes or jobs finish out of
        // order. An identical neighbour shares the pending job's result.
        const ready = await Promise.all(batch)
        signal.throwIfAborted()
        await Promise.all(
          ready.map(async ({ bytes: chunk, hash }) => {
            const existing = ids.get(hash)
            if (existing != null) return record.push(existing)
            const id = ids.size
            ids.set(hash, id)
            record.push(id)
            const length = chunk.length
            const { bytes, encoding } = await codec({ pack: true, pcm, bytes: chunk })
            index.blocks[id] = [bytes.length, length, hash, encoding]
            data[id] = new Blob([bytes])
          }),
        )
      }
    }
    index.records.push(record)
  }
  const meta = new Blob([JSON.stringify(index)])
  if (
    meta.size > maxIndex ||
    !names.length ||
    names.length > 50000 ||
    index.records.length <= names.length + takes
  )
    invalid()
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, meta.size)
  return new Blob([magic, length, await digest(meta), meta, ...data], { type: 'application/octet-stream' })
}

// Inspect only the small directory before the user confirms the destination.
export async function inspectSongFile(file: Blob) {
  if (file.size < header || file.size > maxSize + maxIndex + header) invalid()
  const head = new Uint8Array(await file.slice(0, header).arrayBuffer())
  if (!magic.every((v, i) => head[i] === v || (i === 4 && head[i] === 1))) invalid()
  const length = new DataView(head.buffer).getUint32(magic.length)
  let offset = header + length
  if (!length || length > maxIndex || offset >= file.size) invalid()
  const meta = file.slice(header, offset)
  if (!(await digest(meta)).every((v, i) => head[magic.length + 4 + i] === v)) invalid()
  const { names, takes, records, blocks }: Index = JSON.parse(await meta.text())
  if (
    !Array.isArray(names) ||
    !names.length ||
    names.length > 50000 ||
    !names.every((name) => typeof name === 'string') ||
    !Array.isArray(records) ||
    !Number.isSafeInteger(takes) ||
    takes < 0 ||
    records.length <= names.length + takes ||
    !Array.isArray(blocks)
  )
    invalid()
  const chunks = blocks.map(([stored, size, hash, encoding]) => {
    if (
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > blockSize ||
      !Number.isSafeInteger(stored) ||
      stored <= 0 ||
      stored > size ||
      typeof hash !== 'string' ||
      !/^[\da-f]{64}$/.test(hash) ||
      !['raw', 'zstd', 'dpa'].includes(encoding) ||
      (encoding === 'raw') !== (stored === size) ||
      (encoding === 'dpa' && size % 4 !== 0)
    )
      invalid()
    const chunk = file.slice(offset, offset + stored)
    offset += stored
    return { chunk, size, hash, encoding, references: 0 }
  })
  if (offset !== file.size) invalid()
  let total = 0,
    next = 0
  for (const row of records) {
    if (!Array.isArray(row) || !row.length) invalid()
    let bytes = 0
    for (const i of row) {
      if (!Number.isSafeInteger(i) || i < 0 || i > next || !chunks[i]) invalid()
      if (i === next) next++
      chunks[i].references++
      bytes += chunks[i].size
    }
    total += bytes
    if (total > maxSize) invalid()
  }
  if (next !== chunks.length) invalid()
  return {
    names,
    takes,
    count: records.length,
    reader(signal: AbortSignal, codec: Codec) {
      // Bound the decoded cache even when a library contains many songs.
      const cache = new Map<number, Promise<Blob>>()
      const remaining = chunks.map((b) => b.references)
      let free = 24 * MiB
      async function decode(id: number) {
        const { chunk, hash, encoding, size } = chunks[id]
        let bytes = new Uint8Array(await chunk.arrayBuffer())
        signal.throwIfAborted()
        if (encoding !== 'raw') bytes = (await codec({ pack: false, bytes, encoding, size })).bytes
        if (bytes.length !== size || hex(await digest(bytes)) !== hash) invalid()
        // Detach verified bytes from Android document-provider slices,
        // which the WebView rejects as IndexedDB attachments.
        return new Blob([bytes])
      }
      function block(id: number) {
        const { size } = chunks[id]
        const part = cache.get(id) ?? decode(id)
        if (--remaining[id] === 0) {
          if (cache.delete(id)) free += size
        } else if (!cache.has(id) && size <= free) {
          cache.set(id, part)
          free -= size
        }
        return part
      }
      return async (position: number) => {
        const parts: Blob[] = []
        const record = records[position]
        for (let i = 0; i < record.length; i += lanes) {
          signal.throwIfAborted()
          parts.push(...(await Promise.all(record.slice(i, i + lanes).map(block))))
        }
        signal.throwIfAborted()
        return parseBody(new Blob(parts))
      }
    },
  }
}
export type SongFile = Awaited<ReturnType<typeof inspectSongFile>>
