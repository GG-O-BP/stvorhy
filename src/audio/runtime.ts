import { nativeWorker } from './nativeCompute.ts'
import { nativeSession } from './nativeSession.ts'
import * as ort from 'onnxruntime-web/wasm'
import { readModelParts } from './modelParts.ts'

declare const __ANDROID_MODEL_SIZES__: Record<string, number>

ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
if (globalThis.location) ort.env.wasm.wasmPaths = new URL('/runtime/', globalThis.location.href).href
ort.env.logLevel = 'error'

let capability: Promise<boolean> | undefined
export function gpuAvailable() {
  const gpu = (
    globalThis.navigator as
      | (Navigator & {
          gpu?: {
            requestAdapter(options: {
              powerPreference: 'high-performance'
            }): Promise<{ info?: { isFallbackAdapter?: boolean } } | null>
          }
        })
      | undefined
  )?.gpu
  if (!gpu) return Promise.resolve(false)
  return (capability ??= gpu
    .requestAdapter({ powerPreference: 'high-performance' })
    .then((adapter) => !!adapter && !adapter.info?.isFallbackAdapter)
    .catch(() => false))
}

// Quantized encoders and tiny per-frame heads stay on CPU. Keep the GPU's
// fallback local, including failures first raised during kernel compilation.
export async function session(
  source: string | Uint8Array,
  accelerate = true,
  externalData?: ort.InferenceSession.SessionOptions['externalData'],
  tuning?: ort.InferenceSession.SessionOptions,
) {
  const web = () => webSession(source, accelerate, externalData, tuning)
  if (nativeWorker && typeof source === 'string' && !externalData) {
    const name = /^\/models\/([a-z0-9_-]+)\.onnx$/.exec(source)?.[1]
    if (name) return nativeSession(name, web).catch(web)
  }
  return web()
}

async function webSession(
  source: string | Uint8Array,
  accelerate: boolean,
  externalData?: ort.InferenceSession.SessionOptions['externalData'],
  tuning?: ort.InferenceSession.SessionOptions,
) {
  let backend: typeof ort = ort
  const create = async (gpu: boolean) => {
    backend = gpu ? await import('onnxruntime-web/webgpu') : ort
    if (gpu) {
      backend.env.webgpu.powerPreference = 'high-performance'
      backend.env.wasm.wasmPaths = ort.env.wasm.wasmPaths
      backend.env.wasm.numThreads = 1
      backend.env.wasm.proxy = false
      backend.env.logLevel = 'error'
    }

    const options: ort.InferenceSession.SessionOptions = {
      executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'],
      executionMode: 'sequential',
      graphOptimizationLevel: 'all',
      ...tuning,
      externalData,
    }
    if (typeof source !== 'string') return backend.InferenceSession.create(source, options)
    // Keep the assembled bytes local to session creation. A GPU fallback
    // can read them again without retaining a second copy for every run.
    const size = typeof __ANDROID_MODEL_SIZES__ !== 'undefined' && __ANDROID_MODEL_SIZES__[source]
    if (size) return backend.InferenceSession.create(await readModelParts(source, size), options)
    return backend.InferenceSession.create(source, options)
  }
  if (!accelerate || !(await gpuAvailable())) return create(false)
  try {
    let active = await create(true),
      gpu = true
    const run: ort.InferenceSession['run'] = async (
      feeds: ort.InferenceSession.FeedsType,
      ...args: unknown[]
    ) => {
      // The two ORT entry points bundle different Tensor constructors.
      // Rewrap the existing buffer without copying it across threads.
      const execute = () => {
        if (!gpu) return Reflect.apply(active.run, active, [feeds, ...args])
        const mapped = Object.fromEntries(
          Object.entries(feeds).map(([key, t]) => [key, new backend.Tensor(t.type, t.data, t.dims)]),
        )
        return Reflect.apply(active.run, active, [mapped, ...args])
      }
      try {
        return await execute()
      } catch (error) {
        if (!gpu) throw error
        // Do not repeatedly compile a failing graph after a device loss.
        // A fresh worker probes the adapter again on the next job.
        capability = Promise.resolve(false)
        gpu = false
        await active.release().catch(() => {})
        active = await create(false)
        return execute()
      }
    }
    return new Proxy(active, {
      get(_target, key) {
        if (key === 'run') return run
        const v = Reflect.get(active, key, active)
        return typeof v === 'function' ? v.bind(active) : v
      },
    })
  } catch {
    capability = Promise.resolve(false)
    return create(false)
  }
}
export const packRoot = '/runtime/engines/'
export const loadPack = (path: string, accelerate = true) => session(packRoot + path + '.onnx', accelerate)
