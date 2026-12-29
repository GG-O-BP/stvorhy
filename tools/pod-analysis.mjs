// Reuse the app's worker code and data contracts. There is one process per
// phase so CUDA arenas from the melody models are released before separation.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { usePodCpu } from './pod-runtime.mjs'
import { analyzeBlock } from '../src/audio/analyze.worker.ts'

let warning
async function invoke(data) {
  let result
  self.postMessage = (message) => {
    if (message.warning) warning = message.warning
    if (message.done || message.error) result = message
  }
  await analyzeBlock({ data })
  if (!result || result.error) throw Error(result?.error || 'Incomplete analysis')
  return result
}

async function main() {
  const [phase, mode, channels, threshold] = process.argv.slice(2)
  const raw = readFileSync(0)
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  const options = { mode, gate: Number(threshold) }
  if (phase === 'before' || phase === 'melody') {
    const stereo = channels === '2'
    const left = stereo ? pcm.subarray(0, pcm.length / 2) : pcm
    const right = stereo ? pcm.subarray(left.length) : undefined
    const { pitch } = await invoke({ ...options, left, right, pitchOnly: true })
    writeFileSync('pitch.json', JSON.stringify(pitch, arrays))
    return
  }
  // The small frame models and Swift run on the Pod CPU to avoid a CUDA
  // teardown crash. The separate melody pass still uses the GPU.
  if (mode === 'swift' || mode === 'split' || mode === 'mftfa') usePodCpu()
  const prior =
    mode === 'split' || mode === 'mftfa' ? JSON.parse(readFileSync('pitch.json', 'utf8')) : undefined
  if (prior) {
    prior.hz = Float32Array.from(prior.hz)
    prior.confidence = Float32Array.from(prior.confidence)
  }
  const { frames, pitch } = await invoke({
    ...options,
    left: pcm,
    separated: true,
    pitch: prior,
  })
  const result = JSON.stringify({ frames, pitch, warning }, arrays)
  writeFileSync('analysis.gz', gzipSync(result, { level: 2 }))
}
function arrays(_, value) {
  return value instanceof Float32Array ? Array.from(value) : value
}
main().catch(() => {
  process.exitCode = 1
})
