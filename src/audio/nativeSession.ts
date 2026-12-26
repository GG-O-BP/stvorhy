import { Tensor, type InferenceSession } from 'onnxruntime-web/wasm'
import { compute } from './nativeCompute.ts'

const decoder = new TextDecoder()
const types = { float32: Float32Array, float64: Float64Array, int64: BigInt64Array, int32: Int32Array }
type Field = { name: string; kind: keyof typeof types; dims: number[]; length: number }

export function outputTensors(bytes: ArrayBuffer) {
  const length = new DataView(bytes).getUint32(0, true)
  let offset = 4 + length
  const fields: Field[] = JSON.parse(decoder.decode(new Uint8Array(bytes, 4, length)))
  const tensors: Record<string, Tensor> = {}
  for (const { name, kind, dims, length } of fields) {
    const ArrayType = types[kind]
    const end = offset + length * ArrayType.BYTES_PER_ELEMENT
    const data = new ArrayType(bytes.slice(offset, end))
    tensors[name] = new Tensor(kind, data, dims)
    offset = end
  }
  if (offset !== bytes.byteLength) throw Error('output size')
  return tensors
}

// Only the built-in models use the named-feeds, all-outputs subset of ORT.
// Uploaded graphs and models with external data stay in the isolated worker.
export async function nativeSession(name: string, fallback: () => Promise<InferenceSession>) {
  const release = () => compute({ op: 'release', name }).catch(() => {})
  const open = await compute({ op: 'open', name, serial: false }).catch(async (err) => {
    await release()
    throw err
  })
  const { inputNames, outputNames, provider, threads } = JSON.parse(decoder.decode(open))
  console.info('[Stvorhy]', name, provider, threads)
  let web: Promise<InferenceSession> | undefined
  return {
    inputNames,
    outputNames,
    async run(feeds: InferenceSession.FeedsType) {
      if (!web) {
        try {
          const entries = Object.entries(feeds)
          const inputs = entries.map(([name, t]) => ({ name, kind: t.type, dims: t.dims }))
          return outputTensors(
            await compute(
              { op: 'run', name, inputs },
              entries.map(([, t]) => t.data as ArrayBufferView),
            ),
          )
        } catch {
          await release()
          web = fallback()
        }
      }
      return (await web).run(feeds)
    },
    async release() {
      if (web) await (await web).release()
      else await release()
    },
  } as InferenceSession
}
