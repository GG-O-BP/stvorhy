// Keep the same padding, window reuse and fades as the Tauri worker.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { separateBlocks } from '../src/audio/separate.ts'

const [model, ...options] = process.argv.slice(2)
if (!['neri', 'gabor'].includes(model)) throw Error('Unknown model')
const path = join(process.env.CARGO_TARGET_DIR || 'target', 'release', 'examples', 'compare')
const child = spawn(path, [model, '-', ...options], { stdio: ['pipe', 'pipe', 'inherit'] })
const exited = once(child, 'exit')
const stream = child.stdout[Symbol.asyncIterator]()
async function run(input) {
  const output = new Float32Array(input.length / 2)
  const bytes = new Uint8Array(output.buffer)
  child.stdin.write(Buffer.from(input.buffer))
  let offset = 0
  while (offset < bytes.length) {
    const { value, done } = await stream.next()
    if (done) throw Error('Native model stopped before returning a complete window')
    bytes.set(value, offset)
    offset += value.byteLength
  }
  return output
}
try {
  const pcm = readFileSync(0)
  const mix = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
  const { guide } = await separateBlocks(mix, mix, run, () => {}, model)
  process.stdout.write(Buffer.from(guide.buffer))
} finally {
  child.stdin.end()
  const [code] = await exited
  if (code !== 0) throw Error('Native separation failed')
}
