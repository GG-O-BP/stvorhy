import { compute, nativeWorker } from './nativeCompute.ts'
import { RubberBandInterface, RubberBandOption as Option } from 'rubberband-wasm'
import { SR } from './core.ts'

let library: Promise<WebAssembly.Module> | undefined
async function moduleForWorker() {
  if (!globalThis.location) {
    const fs = await import(/* @vite-ignore */ 'node:fs/promises')
    return WebAssembly.compile(
      await fs.readFile(new URL('../../public/runtime/rubberband.wasm', import.meta.url)),
    )
  }
  const response = await fetch('/runtime/rubberband.wasm')
  if (!response.ok) throw Error('Rubber Band')
  return WebAssembly.compile(await response.arrayBuffer())
}

// R3 offline processing performs its own start/end delay compensation. Both
// passes see the same frames, including the partial last block and its flag.
export async function rubber(
  samples: Float32Array,
  tempo: number,
  key: number,
  progress?: (n: number) => void,
) {
  const target = new Float32Array(Math.round(samples.length / tempo))
  const block = 4096
  if (nativeWorker && !/Android/i.test(navigator.userAgent)) {
    try {
      await compute({ op: 'rubber', tempo, key, frames: samples.length })
      let written = 0
      const stride = 64 * block
      for (const study of [true, false]) {
        for (let i = 0; i < samples.length; i += stride) {
          const pcm = samples.subarray(i, i + stride)
          const output = await compute({ op: 'process', study, last: i + pcm.length === samples.length }, [
            pcm,
          ])
          if (!study) {
            const part = new Float32Array(output).subarray(0, target.length - written)
            target.set(part, written)
            written += part.length
          }
          progress?.(0.5 * ((study ? 0 : 1) + (i + pcm.length) / samples.length))
        }
      }
      if (written < target.length - 1) throw Error('R3')
      return target
    } catch {
      target.fill(0)
    } finally {
      await compute({ op: 'release', name: 'rubber' }).catch(() => {})
    }
  }
  const api = await RubberBandInterface.initialize(await (library ??= moduleForWorker()))
  const state = api.rubberband_new(
    SR,
    1,
    Option.RubberBandOptionEngineFiner |
      Option.RubberBandOptionFormantPreserved |
      Option.RubberBandOptionPitchHighQuality |
      Option.RubberBandOptionThreadingNever,
    1 / tempo,
    2 ** (key / 12),
  )
  if (!state) throw Error('Rubber Band R3')
  const ptr = api.malloc(block * 4),
    table = api.malloc(4)
  try {
    api.memWritePtr(table, ptr)
    api.rubberband_set_expected_input_duration(state, samples.length)
    api.rubberband_set_max_process_size(state, block)
    let written = 0
    for (let pass = 0; pass < 2; pass++) {
      for (let start = 0; start < samples.length; start += block) {
        const x = samples.subarray(start, start + block)
        const last = Number(start + x.length === samples.length)
        api.memWrite(ptr, x)
        if (pass === 0) api.rubberband_study(state, table, x.length, last)
        else {
          api.rubberband_process(state, table, x.length, last)
          let available
          while ((available = api.rubberband_available(state)) > 0) {
            const count = api.rubberband_retrieve(state, table, Math.min(available, block))
            if (!count) throw Error('Rubber Band R3')
            const n = Math.min(count, target.length - written)
            target.set(api.memReadF32(ptr, n), written)
            written += n
          }
        }
        if (start % (block * 16) === 0) progress?.(0.5 * (pass + start / samples.length))
      }
    }
    if (written < target.length - 1) throw Error('Rubber Band R3 출력 길이 오류')
    return target
  } finally {
    api.rubberband_delete(state)
    api.free(table)
    api.free(ptr)
  }
}
