import { Tensor, InferenceSession, env } from 'onnxruntime-web/wasm'
import { unzipSync } from 'fflate'
import {
  hop,
  voices,
  bins,
  frequencies,
  contours,
  multiScale,
  harmonicMask,
  resynthesize,
  link,
  identities,
  createTracks,
} from './choir.ts'

env.wasm.numThreads = 1
env.wasm.proxy = false
env.wasm.wasmPaths = new URL('/runtime/', self.location.href).href
const options: InferenceSession.SessionOptions = { executionProviders: ['wasm'], executionMode: 'sequential' }
const bad = () => Error('공식 가중치를 변환한 M0TET·VESPA ONNX 묶음을 확인하세요.')
const progress = (stage: string, progress: number) => self.postMessage({ stage, progress })
self.onmessage = async ({ data }: { data: { pack: Blob; samples: Float32Array; start: number } }) => {
  const sessions: InferenceSession[] = []
  try {
    const { pack, samples, start } = data
    if (pack.size > 115 * 1024 * 1024 || samples.length < 16384) throw bad()
    progress('기기 내 합창 모델 읽기', 0)
    const files = unzipSync(new Uint8Array(await pack.arrayBuffer()), {
      filter: (entry) => {
        if (!['m0tet.onnx', 'vespa.onnx'].includes(entry.name)) return false
        if (entry.originalSize > 90 * 1024 * 1024 || entry.compression !== 0) throw bad()
        return true
      },
    })
    for (const key of ['m0tet.onnx', 'vespa.onnx']) {
      if (!files[key]) throw bad()
      sessions.push(await InferenceSession.create(files[key], options))
      delete files[key]
    }
    const [transcribe, head] = sessions
    const frameCount = Math.ceil(samples.length / hop)
    const audio = Array.from({ length: voices }, () => new Float32Array(samples.length))
    const pitch = audio.map(() => new Float32Array(frameCount)),
      confidence = audio.map(() => new Float32Array(frameCount))
    let last: Float32Array[] | undefined
    // Bounded context keeps the attention matrix off the UI thread and below
    // device memory limits. Discard context outside each output window.
    const stride = 640,
      context = 56
    for (let i = 0; i < frameCount; i += stride) {
      const begin = Math.max(i - context, 0),
        end = Math.min(frameCount, i + stride)
      const x = samples.subarray(begin * hop, Math.min(samples.length, (end + context) * hop))
      const count = Math.floor(x.length / hop) + 1
      progress('M0TET · 동시 음높이 추정', i / frameCount)
      const z = await transcribe.run({ features: new Tensor('float32', multiScale(x), [1, 4, count, bins]) })
      const presence = z.voiced.data as Float32Array
      if (presence.length !== count * voices) throw bad()
      const f0 = contours(z.pitch.data as Float32Array, presence)
      const assignment = link(last, identities(z.timbre.data as Float32Array, presence))
      last = assignment.identity
      progress('VESPA · 성부별 소리 분리', ((i + end) * 0.5) / frameCount)
      const mask = await head.run({
        encoded: z.encoded,
        prior: new Tensor('float32', harmonicMask(f0), [1, voices, count, frequencies]),
      })
      const wave = resynthesize(x, mask.mask.data as Float32Array)
      for (let v = 0; v < voices; v++) {
        const k = assignment.order[v]
        audio[v].set(wave[k].subarray((i - begin) * hop, (end - begin) * hop), i * hop)
        for (let j = i; j < end; j++) {
          pitch[v][j] = f0[k * count + j - begin]
          confidence[v][j] = presence[(j - begin) * voices + k]
        }
      }
      for (const t of [...Object.values(mask), ...Object.values(z)]) t.dispose()
    }
    const tracks = createTracks(audio, pitch, confidence, start)
    if (!tracks.length) throw Error('활성 성부를 확인할 수 없습니다.')
    self.postMessage({ done: true, tracks }, { transfer: tracks.map((t) => t.samples.buffer) })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : '합창 분석 실패' })
  } finally {
    for (const s of sessions) await s.release()
  }
}
