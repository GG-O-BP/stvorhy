import { compute, nativeWorker } from './nativeCompute.ts'
import { RubberBandInterface, RubberBandOption as Option } from 'rubberband-wasm'
import { SR } from './core.ts'
import type { PairedStem } from './mix.ts'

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
  paired?: PairedStem,
) {
  const target = new Float32Array(Math.round(samples.length / tempo))
  const block = 4096
  if (nativeWorker && !/Android/i.test(navigator.userAgent)) {
    try {
      await compute({ op: 'rubber', tempo, key, frames: samples.length, paired: !!paired })
      let written = 0
      const stride = 64 * block
      for (const study of [true, false]) {
        for (let i = 0; i < samples.length; i += stride) {
          const pcm = samples.subarray(i, i + stride)
          const input = paired ? [pcm, paired.samples.subarray(i, i + stride)] : [pcm]
          const output = await compute(
            { op: 'process', study, last: i + pcm.length === samples.length },
            input,
          )
          if (!study) {
            const result = new Float32Array(output)
            const frames = paired ? result.length / 2 : result.length
            const count = Math.min(frames, target.length - written)
            target.set(result.subarray(0, count), written)
            if (paired) paired.target.set(result.subarray(frames, frames + count), written)
            written += count
          }
          progress?.(0.5 * ((study ? 0 : 1) + (i + pcm.length) / samples.length))
        }
      }
      if (written < target.length - 1) throw Error('R3')
      return target
    } catch {
      target.fill(0)
      paired?.target.fill(0)
    } finally {
      await compute({ op: 'release', name: 'rubber' }).catch(() => {})
    }
  }
  const api = await RubberBandInterface.initialize(await (library ??= moduleForWorker()))
  const channels = paired ? 2 : 1
  const state = api.rubberband_new(
    SR,
    channels,
    Option.RubberBandOptionEngineFiner |
      Option.RubberBandOptionFormantPreserved |
      Option.RubberBandOptionPitchHighQuality |
      Option.RubberBandOptionThreadingNever,
    1 / tempo,
    2 ** (key / 12),
  )
  if (!state) throw Error('Rubber Band R3')
  const ptr = api.malloc(block * 4 * channels),
    side = ptr + block * 4,
    table = api.malloc(4 * channels)
  try {
    api.memWritePtr(table, ptr)
    if (paired) api.memWritePtr(table + 4, side)
    api.rubberband_set_expected_input_duration(state, samples.length)
    api.rubberband_set_max_process_size(state, block)
    let written = 0
    for (let pass = 0; pass < 2; pass++) {
      for (let start = 0; start < samples.length; start += block) {
        const x = samples.subarray(start, start + block)
        const last = Number(start + x.length === samples.length)
        api.memWrite(ptr, x)
        if (paired) api.memWrite(side, paired.samples.subarray(start, start + block))
        if (pass === 0) api.rubberband_study(state, table, x.length, last)
        else {
          api.rubberband_process(state, table, x.length, last)
          let available
          while ((available = api.rubberband_available(state)) > 0) {
            const count = api.rubberband_retrieve(state, table, Math.min(available, block))
            if (!count) throw Error('Rubber Band R3')
            const n = Math.min(count, target.length - written)
            target.set(api.memReadF32(ptr, n), written)
            if (paired) paired.target.set(api.memReadF32(side, n), written)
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
