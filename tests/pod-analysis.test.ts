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
async function analyze() {
  const audio = new Float32Array(44100 * 13)
  for (const start of [0, 12]) audio.fill(0.15, start * 44100, start * 44100 + 22050)
  const process = {
    argv: ['node', 'analysis.cjs', 'after', 'swift', '1', '-55'],
    env: {},
    exitCode: 0,
  }
  const providers = new Map<string, string[]>()
  const files = new WeakMap<ArrayBufferLike, string>()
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
  return { providers, result: JSON.parse(gunzipSync(output).toString()) }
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
