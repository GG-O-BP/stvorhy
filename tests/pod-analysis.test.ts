import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { gunzipSync } from 'node:zlib'
import program from '../src/audio/pod.generated.ts'

const pod = gunzipSync(Buffer.from(program, 'base64')).toString()
const require = createRequire(import.meta.url)

// Run the shipped program with real model hashes and deterministic outputs.
async function analyze(faults: (number | 'disconnect' | 'corrupt')[] = []) {
  const audio = new Float32Array(44100 * 13)
  for (const start of [0, 12]) audio.fill(0.15, start * 44100, start * 44100 + 22050)
  const process = {
    argv: ['node', 'analysis.cjs', 'after', 'swift', '1', '-55'],
    env: {},
    exitCode: 0,
  }
  const providers = new Map<string, string[]>()
  const files = new WeakMap<ArrayBufferLike, string>()
  const delays: number[] = []
  const errors: string[] = []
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
      async run() {
        const zero = { data: new Float32Array(5) }
        if (name === 'swift-f0.onnx') return { pitch: zero, confidence: zero }
        if (name === 'distortion.onnx') return { rough: zero }
        if (name === 'vibrato.onnx') return { style: zero, vowel: zero, quality: zero }
        if (name === 'timbre.onnx') return { scores: zero }
        assert.fail('Unexpected Pod model ' + name)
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
    console: { ...console, error: (error: unknown) => errors.push(String(error)) },
    require(name: string) {
      if (name === 'node:fs') return fs
      if (name === 'node:timers/promises') return { setTimeout: async (ms: number) => delays.push(ms) }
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
      const fault = name === 'swift-f0.onnx' ? faults.shift() : undefined
      if (fault === 'disconnect') throw new TypeError('Connection closed')
      if (typeof fault === 'number') return new Response(null, { status: fault })
      const bytes = readFileSync('public/models/' + name)
      if (fault === 'corrupt') bytes[0] ^= 1
      const data =
        bytes.buffer.byteLength === bytes.length
          ? bytes.buffer
          : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
      files.set(data, name)
      return { ok: true, arrayBuffer: () => data }
    },
  })
  assert.equal(process.exitCode, 0, errors.join('\n'))
  assert.ok(output)
  return { providers, delays, result: JSON.parse(gunzipSync(output).toString()) }
}

test('Pod handles pitch and frames without a pronunciation worker or model manifest', async () => {
  assert.doesNotMatch(pod, /zipa|romaji\.(?:onnx|txt)|ko-stream|ko-encoder|ko-decoder|ko-joiner/i)
  const { providers, result } = await analyze()
  assert.ok(providers.has('swift-f0.onnx') && providers.has('timbre.onnx'))
  for (const [name, list] of providers) assert.deepEqual(list, ['cpu'], name)
  assert.equal(result.warning, undefined)
  assert.equal(result.lyrics, undefined)
  assert.equal(result.pitch.method, 'swift')
  assert.equal(result.frames.length, Math.floor(13 / 0.016))
})

test('Pod retries temporary model download failures before running inference', async () => {
  const { providers, delays, result } = await analyze([503, 'disconnect'])
  assert.deepEqual(delays, [500, 1000])
  assert.ok(providers.has('swift-f0.onnx'))
  assert.equal(result.pitch.method, 'swift')
})

test('Pod rejects a corrupt model, permanent errors and exhausted retries', async () => {
  await assert.rejects(analyze(['corrupt']), /SwiftF0/)
  await assert.rejects(analyze([403]), /SwiftF0/)
  await assert.rejects(analyze([408, 429, 502]), /SwiftF0/)
})
