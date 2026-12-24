import { Tensor, InferenceSession } from 'onnxruntime-web/wasm'
import './runtime.ts'
import { spectralHead, timeHead, instrumentCore, reconstruct } from './instrumentCore.ts'
import {
  localInstrumentModel,
  validInstrumentModel,
  splitWindows,
  spectralSplit,
  stemLength,
} from './stemSplit.ts'
async function split(input: Float32Array, model: boolean, progress: (n: number) => void) {
  if (!model) return spectralSplit(input, progress)
  const blob = await localInstrumentModel()
  const bytes = blob && (await validInstrumentModel(blob))
  if (!bytes) throw Error('model')
  const network = await InferenceSession.create(instrumentCore(bytes), {
    executionProviders: ['wasm'],
    enableCpuMemArena: false,
    enableMemPattern: false,
    graphOptimizationLevel: 'basic',
    extra: { session: { disable_prepacking: '1' } },
  })
  try {
    return await splitWindows(
      input,
      async (data) => {
        const out = await network.run({ mix: new Tensor('float32', data, [1, 2, stemLength]) })
        return reconstruct(out[spectralHead].data as Float32Array, out[timeHead].data as Float32Array)
      },
      progress,
    )
  } finally {
    await network.release()
  }
}
self.onmessage = async ({ data }: { data: { x: Float32Array; neural: boolean } }) => {
  try {
    const tracks = await split(data.x, data.neural, (n) => postMessage({ n }))
    self.postMessage({ tracks }, { transfer: tracks.map((t) => t.buffer) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
