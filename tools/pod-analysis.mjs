// Reuse the app's worker code and data contracts. There is one process per
// phase so CUDA arenas from the melody models are released before separation.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { usePodCpu } from './pod-runtime.mjs'
import { analyzeBlock } from '../src/audio/analyze.worker.ts'
import { recognizeBlock } from '../src/audio/lyrics.worker.ts'
import { lyricBlock } from '../src/audio/lyricBlock.ts'

let warning
async function invoke(worker, data) {
  let result
  self.postMessage = (message) => {
    if (message.warning) warning = message.warning
    if (message.done || message.error || message.next !== undefined) result = message
  }
  await worker({ data })
  if (!result || result.error) throw Error(result?.error || 'Incomplete analysis')
  return result
}

async function lyrics(guide, language) {
  async function pass(anchors) {
    let start = 0
    for (;;) {
      const block = await invoke(recognizeBlock, lyricBlock(guide, language, start, anchors))
      if (block.done) return block
      start = block.next
    }
  }
  const first = language === 'ja' ? await pass() : undefined
  const { cues } = await pass(first?.blocks)
  if (first) console.info('Japanese CPU: ZIPA blocks', first.blocks.length, 'RomajiASR cues', cues.length)
  if (cues.length) return { language, cues }
  warning =
    language === 'ja'
      ? 'Runpod에서 일본어 발음을 찾지 못했습니다. 분리한 보컬은 유지됩니다.'
      : '가이드에서 발음을 찾지 못했습니다. 발음 설정에서 직접 입력할 수 있어요.'
}

async function main() {
  const [phase, mode, channels, threshold, language] = process.argv.slice(2)
  const raw = readFileSync(0)
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  const options = { mode, gate: Number(threshold) }
  if (phase === 'before') {
    const stereo = channels === '2'
    const left = stereo ? pcm.subarray(0, pcm.length / 2) : pcm
    const right = stereo ? pcm.subarray(left.length) : undefined
    const { pitch } = await invoke(analyzeBlock, { ...options, left, right, pitchOnly: true })
    writeFileSync('pitch.json', JSON.stringify(pitch, arrays))
    return
  }
  // A CUDA session in this process can abort Node on shutdown, even after
  // both CPU recognizers finish. Keep the entire Japanese guide pass on the
  // Pod CPU. Stem Fission and pre-separation pitch still run on the GPU.
  if (language === 'ja') usePodCpu()
  const prior =
    mode === 'split' || mode === 'mftfa' ? JSON.parse(readFileSync('pitch.json', 'utf8')) : undefined
  if (prior) {
    prior.hz = Float32Array.from(prior.hz)
    prior.confidence = Float32Array.from(prior.confidence)
  }
  const { frames, pitch } = await invoke(analyzeBlock, {
    ...options,
    left: pcm,
    separated: true,
    pitch: prior,
  })
  const text =
    language === '-'
      ? undefined
      : await lyrics(pcm, language).catch((error) => {
          warning = error.message
        })
  const result = JSON.stringify({ frames, pitch, lyrics: text, warning }, arrays)
  writeFileSync('analysis.gz', gzipSync(result, { level: 2 }))
}
function arrays(_, value) {
  return value instanceof Float32Array ? Array.from(value) : value
}
main().catch(() => {
  process.exitCode = 1
})
