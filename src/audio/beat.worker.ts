import { loadModel } from './models.ts'
import { Tensor } from 'onnxruntime-web/wasm'
import { beatFeatures, localPeaks } from './structure.ts'

// LiveAnalysis permits one outstanding beat request.
const mono = new Float32Array(127 * 441)
const edge = new Float32Array(1024)
const features = new Float32Array(128 * 128)
const input = new Tensor('float32', features, [1, 128, 128])
const model = loadModel('beat-live')
model.then(
  () => self.postMessage({ ready: true }),
  () => self.postMessage({ error: true }),
)
self.onmessage = async ({ data }) => {
  try {
    const { run, pcm, start } = data
    // Downsample 44.1 -> 22.05 kHz without looking beyond this packet.
    for (let i = 0; i < mono.length; i++) mono[i] = (pcm[i * 2] + pcm[i * 2 + 1]) * 0.5
    beatFeatures(mono, features, edge)
    const { beat, bar } = await (await model).run({ features: input })
    // Live Zero predicts three frames ahead. Timestamps are in the source
    // recording clock, independent of worker latency and playback position.
    const times = (values: Float32Array) => localPeaks(values).map((t) => start + t + 0.06)
    self.postMessage(
      { run, pcm, beats: times(beat.data as Float32Array), bars: times(bar.data as Float32Array) },
      { transfer: [pcm.buffer] },
    )
  } catch {
    self.postMessage({ error: true })
  }
}
