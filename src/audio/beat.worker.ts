import { loadModel } from './models.ts'
import { Tensor } from 'onnxruntime-web/wasm'
import { beatFeatures, localPeaks } from './structure.ts'

const model = loadModel('beat-live')
model.then(
  () => self.postMessage({ ready: true }),
  () => self.postMessage({ error: true }),
)
self.onmessage = async ({ data }) => {
  try {
    const { run, pcm, start } = data
    // Downsample 44.1 -> 22.05 kHz without looking beyond this packet.
    const mono = new Float32Array(127 * 441)
    for (let i = 0; i < mono.length; i++) mono[i] = (pcm[i * 2] + pcm[i * 2 + 1]) * 0.5
    const input = new Tensor('float32', beatFeatures(mono), [1, 128, 128])
    const { beat, bar } = await (await model).run({ features: input })
    // Live Zero predicts three frames ahead. Timestamps are in the source
    // recording clock, independent of worker latency and playback position.
    const times = (values: Float32Array) => localPeaks(values).map((t) => start + t + 0.06)
    self.postMessage({ run, beats: times(beat.data as Float32Array), bars: times(bar.data as Float32Array) })
  } catch {
    self.postMessage({ error: true })
  }
}
