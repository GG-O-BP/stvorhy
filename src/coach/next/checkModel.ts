import { session } from '../../audio/runtime.ts'
import { Tensor } from 'onnxruntime-web/wasm'
import { modelVersions } from '../../audio/installed.generated.ts'
export async function checkModel(key: string) {
  if (!Object.hasOwn(modelVersions, key)) return false
  // The caller has checked the current service worker's manifest or a
  // packaged Tauri app. Open in WASM and release immediately after use.
  const model = await session('/models/' + key + '.onnx', false)
  try {
    if (key !== 'swift-f0') return !!(model.inputNames.length && model.outputNames.length)
    const signal = Float32Array.from(
      { length: 16000 },
      (_, i) => 0.2 * Math.sin((2 * Math.PI * 220 * i) / 16000),
    )
    const { pitch } = await model.run({
      audio: new Tensor('float32', signal, [1, signal.length]),
      fmin: new Tensor('float32', [46.875], []),
      fmax: new Tensor('float32', [2093.75], []),
    })
    return Array.from(pitch.data as Float64Array).some((x) => Math.abs(x - 220) < 10)
  } finally {
    await model.release()
  }
}
