import { blockSize, type Codec, type Encoding } from './song-codec.ts'
import { binaryParts, MiB, parseBody } from './coach/next/parts.ts'

// STVS v1 = magic/version, big-endian index length, SHA-256 of the index,
// JSON index, then unique binary blocks in index order. Records contain
// library songs, takes, assignment snapshots and finally the lesson index.
const magic = new TextEncoder().encode('STVS\x01')
const header = magic.length + 4 + 32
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
  let size = 0
  for await (const row of rows) {
    signal.throwIfAborted()
    const record: number[] = []
    for (const part of binaryParts(row)) {
      const pcm = part instanceof Float32Array
      const source = pcm || part instanceof Blob ? part : invalid()
      const length = source instanceof Blob ? source.size : source.byteLength
      for (let offset = 0; offset < length; offset += blockSize) {
        signal.throwIfAborted()
        const end = Math.min(length, offset + blockSize)
        const chunk =
          source instanceof Blob
            ? new Uint8Array(await source.slice(offset, end).arrayBuffer())
            : new Uint8Array(source.buffer, source.byteOffset + offset, end - offset).slice()
        const hash = hex(await digest(chunk))
        let id = ids.get(hash)
        if (id == null) {
          id = data.length
          ids.set(hash, id)
          const { bytes, encoding } = await codec({ pack: true, pcm, bytes: chunk })
          index.blocks.push([bytes.length, end - offset, hash, encoding])
          data.push(new Blob([bytes]))
        }
        size += end - offset
        if (size > maxSize) invalid()
        record.push(id)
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
  if (!magic.every((v, i) => head[i] === v)) invalid()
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
      const cache = new Map<number, Blob>()
      const remaining = chunks.map((b) => b.references)
      let free = 24 * MiB
      return async (position: number) => {
        const parts: Blob[] = []
        for (const id of records[position]) {
          signal.throwIfAborted()
          const { chunk, hash, encoding, size } = chunks[id]
          let part = cache.get(id)
          if (!part) {
            let bytes = new Uint8Array(await chunk.arrayBuffer())
            if (encoding !== 'raw') {
              bytes = (await codec({ pack: false, bytes, encoding, size })).bytes
            }
            if (bytes.length !== size || hex(await digest(bytes)) !== hash) invalid()
            // Android document-provider slices can be read, but WebView
            // rejects them as IndexedDB attachments (InvalidBlob). Detach
            // raw blocks too, using the exact bytes already hash-checked.
            part = new Blob([bytes])
            if (remaining[id] > 1 && size <= free) {
              cache.set(id, part)
              free -= size
            }
          }
          if (--remaining[id] === 0 && cache.delete(id)) free += size
          parts.push(part)
        }
        signal.throwIfAborted()
        return parseBody(new Blob(parts))
      }
    },
  }
}
export type SongFile = Awaited<ReturnType<typeof inspectSongFile>>
