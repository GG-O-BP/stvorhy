import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'
import program from '../src/audio/pod.generated.ts'

const pod = gunzipSync(Buffer.from(program, 'base64')).toString()
const require = createRequire(import.meta.url)

// Run the shipped Pod code with deterministic model outputs. Keep the real
// download hashes and vocabularies. STVORHY_TEST_MODELS would force CPU for
// every request and mask a regression in the production provider selection.
async function analyze(language: string, empty = false) {
  const audio = new Float32Array(44100 * 13)
  for (const start of [0, 12]) audio.fill(0.15, start * 44100, start * 44100 + 22050)
  const process = {
    argv: ['node', 'analysis.cjs', 'after', 'swift', '1', '-55', language],
    env: {},
    exitCode: 0,
  }
  const providers = new Map<string, string[]>()
  const files = new WeakMap<ArrayBufferLike, string>()
  const calls: string[] = []
  let output: Buffer | undefined
  const fs = {
    readFileSync(fd: number) {
      assert.equal(fd, 0)
      return Buffer.from(audio.buffer)
    },
    writeFileSync(path: string, data: Buffer) {
      assert.equal(path, 'analysis.gz')
      output = data
    },
  }

  function create(bytes: Uint8Array, options: { executionProviders: string[] }) {
    const name = files.get(bytes.buffer)!
    providers.set(name, Array.from(options.executionProviders))
    return {
      inputNames: ['audio'],
      outputNames: ['logits'],
      async run({ audio }: { audio: { data: Float32Array } }) {
        const zero = { data: new Float32Array(5) }
        if (name === 'swift-f0.onnx') return { pitch: zero, confidence: zero }
        if (name === 'distortion.onnx') return { rough: zero }
        if (name === 'vibrato.onnx') return { style: zero, vowel: zero, quality: zero }
        if (name === 'timbre.onnx') return { scores: zero }
        calls.push(name)
        // A single 'a' 200 ms into the core of each 12 s block.
        if (name === 'zipa.onnx') {
          const data = new Float32Array(127 * 100)
          if (!empty) data[127 * 60 + 4] = 10
          return { log_probs: { data } }
        }
        assert.equal(name, 'romaji.onnx')
        const n = 1 + Math.floor((audio.data.length - 400) / 320)
        const data = new Float32Array(n * 161)
        if (!empty) data[161 * 60 + 5] = 10
        return { logits: { type: 'float32', dims: [1, n, 161], data } }
      },
    }
  }
  await runInNewContext(pod, {
    process,
    Buffer,
    Response,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    atob,
    console,
    require(name: string) {
      if (name === 'node:fs') return fs
      if (name === 'onnxruntime-node')
        return {
          InferenceSession: { create },
          Tensor: class {
            data: unknown
            constructor(_: string, data: unknown) {
              this.data = data
            }
          },
        }
      return require(name)
    },
    async fetch(url: string) {
      const name = new URL(url).pathname.split('/').at(-1)!
      const bytes = readFileSync('public/models/' + name)
      const data =
        bytes.buffer.byteLength === bytes.length
          ? bytes.buffer
          : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
      files.set(data, name)
      return { ok: true, arrayBuffer: () => data }
    },
  })
  assert.equal(process.exitCode, 0)
  assert.ok(output)
  return { providers, calls, result: JSON.parse(gunzipSync(output).toString()) }
}

test('Pod Japanese import keeps all post-separation sessions on its CPU across both passes', async () => {
  const { providers, calls, result } = await analyze('ja')
  assert.deepEqual(calls, ['zipa.onnx', 'zipa.onnx', 'romaji.onnx', 'romaji.onnx'])
  assert.ok(providers.has('swift-f0.onnx') && providers.has('timbre.onnx'))
  for (const [name, list] of providers) assert.deepEqual(list, ['cpu'], name)
  assert.equal(result.warning, undefined)
  assert.equal(result.lyrics.language, 'ja')
  assert.equal(result.lyrics.cues.length, 2)
  assert.equal(result.lyrics.cues[0].text, '아')
  assert.ok(result.lyrics.cues[1].t >= 12)
})

test('Empty Japanese output preserves analysis and reports the remote failure', async () => {
  const { result } = await analyze('ja', true)
  assert.ok(result.frames.length)
  assert.equal(result.lyrics, undefined)
  assert.match(result.warning, /Runpod.*일본어/)
})

test('Pod without lyrics still uses CUDA and skips both recognizers', async () => {
  const { providers, calls, result } = await analyze('-')
  assert.deepEqual(providers.get('swift-f0.onnx'), ['cuda', 'cpu'])
  assert.deepEqual(calls, [])
  assert.equal(result.lyrics, undefined)
})
