// Feed the native ONNX benchmark exactly the worker's resampler and ZIPA features.
import { readFileSync, writeFileSync } from 'node:fs'
import { sample16 } from '../src/audio/dsp.ts'
import { SR } from '../src/audio/core.ts'
import { filterBanks } from '../src/audio/fbank.ts'

for (const prefix of process.argv.slice(2)) {
  const data = readFileSync(prefix + '.raw')
  const wave = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
  for (const start of [0, 12]) {
    const padded = new Float32Array(SR * 14)
    padded.set(wave.subarray(Math.max(0, (start - 1) * SR), (start + 13) * SR), start === 0 ? SR : 0)
    const x = sample16(padded, SR, padded.length / 2, new Float32Array(16000 * 14))
    writeFileSync(prefix + '-' + start + '.pcm', x)
    writeFileSync(prefix + '-' + start + '.mel', filterBanks(x))
  }
}
