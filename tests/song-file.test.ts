import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { blockSize, makeCodec, type Codec } from '../src/song-codec.ts'
import { inspectSongFile, writeSongFile } from '../src/song-file.ts'

const binary = new Uint8Array(await readFile(new URL('../src/song-codec.wasm', import.meta.url)))
const codec = await makeCodec(binary.buffer)
const signal = new AbortController().signal
function signalData(n: number, pcm16 = false) {
  const samples = new Float32Array(n)
  let seed = 1,
    phase = 0
  for (let i = 0; i < n; i++) {
    const t = i / 44100
    seed = (seed * 1664525 + 1013904223) >>> 0
    phase += 0.031 + 0.006 * Math.sin(3 * t) + 0.001 * Math.sin(25 * t)
    const y =
      (0.35 * Math.sin(phase) + 0.08 * Math.sin(2 * phase) + 0.035 * Math.sin(4 * phase)) *
        (0.5 + 0.4 * Math.sin(10 * t)) +
      (seed / 4294967296 - 0.5) * 0.003
    samples[i] = pcm16 ? (Math.round(y * 32768) | 0) / 32768 : y
  }
  return samples
}

test('DPA preserves signed zero, subnormals, non-finite payloads, extremes and every sample bit', async () => {
  for (const n of [65536, 65537, 65567, 65568, 66559]) {
    const samples = signalData(n)
    const bits = new Uint32Array(samples.buffer)
    bits.set(
      [0, 0x80000000, 0x7f800000, 0xff800000, 0x7fffffff, 0x7fa00305, 0x807fffff, 1, 0xff7fffff, 0x3f800000],
      1019,
    )
    const bytes = new Uint8Array(samples.buffer)
    const packed = await codec({ pack: true, pcm: true, bytes })
    assert.equal(packed.encoding, 'dpa')
    const out = await codec({ pack: false, ...packed, size: bytes.length })
    assert.deepEqual(out.bytes, bytes)
    await assert.rejects(
      codec({ pack: false, ...packed, bytes: packed.bytes.slice(0, -1), size: bytes.length }),
    )
  }
})

test('v1 fixed-width partitions still decode and v2 predicts smooth PCM without quantizing it', async () => {
  // A ramp encoded by the original STVS 1 WASM, with second differences.
  const bytes = Uint8Array.from(
    Buffer.from('fg4CqKqqqqqqqqpAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBA', 'base64'),
  )
  const legacy = await codec({ pack: false, encoding: 'dpa', size: 4096, bytes })
  assert.deepEqual(
    new Float32Array(legacy.bytes.buffer),
    Float32Array.from({ length: 1024 }, (_, i) => i / 1024),
  )
  const input = new Uint8Array(signalData(1048576).buffer)
  const packed = await codec({ pack: true, pcm: true, bytes: input })
  assert.equal(packed.encoding, 'dpa')
  assert.equal(packed.bytes[0], 255)
  assert.ok(packed.bytes.length < input.length * 0.65)
  assert.deepEqual((await codec({ pack: false, ...packed, size: input.length })).bytes, input)
})

test('partial partitions, unaligned tails and abrupt exponent changes round-trip', async () => {
  for (const n of [1, 5, 23, 31, 32, 33, 64, 69, 255, 256, 257, 517, 1023]) {
    const data = signalData(8192 + n)
    const bits = new Uint32Array(data.buffer)
    for (let i = 0; i < 4096; i += 67) {
      bits.set([0x80000000, 0x00800000, 0x7f7fffff, 0xffffffff, 1, 0, 0x7f800000], i)
    }
    const bytes = new Uint8Array(data.buffer)
    const packed = await codec({ pack: true, pcm: true, bytes })
    assert.deepEqual((await codec({ pack: false, ...packed, size: bytes.length })).bytes, bytes)
  }
})

test('per-block selection for integer PCM, repetitive data, metadata and incompressible bytes', async () => {
  const integer = new Uint8Array(signalData(blockSize / 4, true).buffer)
  const silent = new Uint8Array(blockSize)
  const meta = new TextEncoder().encode('가이드 분석, 발음과 레슨 기록 '.repeat(900))
  const raw = crypto.getRandomValues(new Uint8Array(4096))
  for (const [bytes, encoding] of [
    [integer, 'dpa'],
    [silent, 'zstd'],
    [meta, 'zstd'],
    [raw, 'raw'],
  ] as const) {
    const packed = await codec({ pack: true, pcm: bytes !== meta, bytes })
    assert.equal(packed.encoding, encoding)
    assert.deepEqual((await codec({ pack: false, ...packed, size: bytes.length })).bytes, bytes)
    if (encoding === 'dpa') assert.ok(packed.bytes.length < integer.length * 0.34)
    if (encoding === 'zstd') {
      const joined = new Uint8Array(packed.bytes.length * 2)
      joined.set(packed.bytes)
      joined.set(packed.bytes, packed.bytes.length)
      await assert.rejects(codec({ pack: false, ...packed, bytes: joined, size: bytes.length }))
      await assert.rejects(codec({ pack: false, ...packed, size: bytes.length - 1 }))
    }
  }
})

test('bounded decoder rejects malformed dimensions and modes without growing its memory', async () => {
  for (const size of [0, -1, blockSize + 1, Number.NaN]) {
    await assert.rejects(codec({ pack: false, encoding: 'dpa', size, bytes: new Uint8Array([0]) }))
  }
  for (const bytes of [
    [0, 0, 0xff],
    [255, 0, 1],
    [50, 30, 1],
    [42, 128, 1],
    [127, 0, 32, 0, 0, 0, 0],
    [127, 0, 63],
    [255, 0, 0, 0, 0, 0, 0, 255, 0, 0],
  ]) {
    await assert.rejects(codec({ pack: false, encoding: 'dpa', size: 4096, bytes: new Uint8Array(bytes) }))
  }
  const { instance } = await WebAssembly.instantiate(binary)
  const memory = instance.exports.memory as WebAssembly.Memory
  const start = memory.buffer.byteLength
  const fill = new Uint8Array(memory.buffer, (instance.exports.input as () => number)(), 1024)
  const decode = instance.exports.unalign as (n: number, s: number) => number
  for (let i = 1; i <= 1024; i++) {
    fill.fill(i & 255)
    decode(i, 16384)
  }
  assert.equal(memory.buffer.byteLength, start)
})

test('file chunks span 4 MiB, deduplicate snapshots and verify the index and payload', async () => {
  const samples = signalData(blockSize / 4 + 32769)
  const pcm = new Float32Array(samples.buffer, 4)
  async function* rows() {
    yield { pcm, copy: pcm, guide: '예시' }
    yield { pcm: pcm.slice(), notes: ['기록'] }
    yield { index: new Blob(['abc'], { type: 'text/plain' }) }
  }
  let count = 0
  const counted: Codec = async (job) => {
    if (job.pack && job.pcm) count++
    return codec(job)
  }
  const blob = await writeSongFile(['예시'], 1, rows(), signal, counted)
  assert.equal(count, 2)
  assert.ok(blob.size < pcm.byteLength * 0.75)
  const file = await inspectSongFile(blob)
  const read = file.reader(signal, codec)
  const row = (await read(0)) as { pcm: Float32Array; copy: Float32Array }
  assert.equal(row.pcm, row.copy)
  assert.deepEqual(row.pcm, pcm)
  assert.deepEqual(((await read(1)) as typeof row).pcm, pcm)
  const index = ((await read(2)) as { index: Blob }).index
  assert.equal(await index.text(), 'abc')
  assert.equal(index.type, 'text/plain')
  await assert.rejects(inspectSongFile(blob.slice(0, -1)))
  const raw = new Uint8Array(await blob.arrayBuffer())
  assert.equal(raw[4], 2)
  raw[4] = 3
  await assert.rejects(inspectSongFile(new Blob([raw])))
  raw[4] = 2
  raw[42] ^= 1
  await assert.rejects(inspectSongFile(new Blob([raw])))
  raw[42] ^= 1
  raw[raw.length >> 1] ^= 1
  const broken = await inspectSongFile(new Blob([raw]))
  await assert.rejects(broken.reader(signal, codec)(0))
  await assert.rejects(writeSongFile(['예시'], 1, rows(), AbortSignal.abort(), codec))
  await assert.rejects(file.reader(AbortSignal.abort(), codec)(1))
})

test('same-batch duplicates and reordered completions preserve video bytes and metadata', async () => {
  const first = new Uint8Array(blockSize).fill(23)
  const last = new Uint8Array(10231).fill(88)
  const movie = new Blob([first, first, last], { type: 'video/mp4' })
  async function* rows() {
    yield { video: { file: movie, start: 0.5 } }
    yield { marker: 1 }
  }
  let jobs = 0
  const delayed: Codec = async (job) => {
    if (job.pack && job.bytes.length === blockSize) {
      jobs++
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return codec(job)
  }
  const packed = await writeSongFile(['movie'], 0, rows(), signal, delayed)
  assert.equal(jobs, 1)
  const read = async (file: Blob) => {
    const info = await inspectSongFile(file)
    const row = (await info.reader(signal, codec)(0)) as { video: { file: Blob; start: number } }
    assert.equal(row.video.start, 0.5)
    assert.equal(row.video.file.type, movie.type)
    assert.deepEqual(await row.video.file.arrayBuffer(), await movie.arrayBuffer())
  }
  await read(packed)
  // Raw + Zstd blocks have the same directory and body layout in v1.
  await read(new Blob([packed.slice(0, 4), Uint8Array.of(1), packed.slice(5)]))
})
