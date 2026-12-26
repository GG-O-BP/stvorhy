type Bytes = Uint8Array<ArrayBuffer>
export type Encoding = 'raw' | 'zstd' | 'dpa'
export type Job = { bytes: Bytes } & (
  { pack: true; pcm: boolean } | { pack: false; encoding: Encoding; size: number }
)
export type Result = { bytes: Bytes; encoding: Encoding }
export type Codec = (job: Job) => Promise<Result>

export const blockSize = 4 * 1024 * 1024
type Module = {
  memory: WebAssembly.Memory
  input(): number
  output(): number
  compress(n: number): number
  decompress(n: number, size: number): number
  align(n: number): number
  unalign(n: number, size: number): number
}

// Each worker has fixed-size buffers and a single outstanding request.
// The module has no system imports and never allocates from file headers.
export async function makeCodec(wasm: ArrayBuffer): Promise<Codec> {
  const { instance } = await WebAssembly.instantiate(wasm)
  const mod = instance.exports as unknown as Module
  const input = new Uint8Array(mod.memory.buffer, mod.input(), blockSize)
  const output = new Uint8Array(mod.memory.buffer, mod.output(), blockSize)
  const verbatim = (bytes: Bytes): Result => ({ bytes, encoding: 'raw' })

  // Plain Zstd wins on repetitive signals. Probe small windows across the
  // block, so a quiet intro doesn't determine the whole recording's format.
  function preferDpa(bytes: Bytes) {
    const width = Math.min(32768, bytes.length)
    const count = Math.min(3, Math.floor(bytes.length / width))
    let dpa = 0,
      zstd = 0
    for (let i = 0; i < count; i++) {
      const center = ((i + 0.5) * bytes.length) / count
      const offset = Math.floor((center - width / 2) / 4) * 4
      input.set(bytes.subarray(offset, offset + width))
      dpa += mod.align(width) || width
      zstd += mod.compress(width) || width
    }
    return dpa < zstd
  }

  return async (job) => {
    const { bytes } = job
    const n = bytes.length
    if (!n || n > blockSize) throw Error('STVS block')
    if (job.pack) {
      if (n < 64) return verbatim(bytes)
      const dpa = job.pcm && n >= 1024 && preferDpa(bytes)
      input.set(bytes)
      const length = dpa ? mod.align(n) : mod.compress(n)
      if (!length || length >= n) return verbatim(bytes)
      return { bytes: output.slice(0, length), encoding: dpa ? 'dpa' : 'zstd' }
    }
    const { size, encoding } = job
    if (!Number.isSafeInteger(size) || size <= 0 || size > blockSize) throw Error('STVS size')
    if (encoding === 'raw' && size === n) return verbatim(bytes)
    input.set(bytes)
    const length = encoding === 'dpa' ? mod.unalign(n, size) : mod.decompress(n, size)
    if (length !== size) throw Error('STVS decode')
    return { bytes: output.slice(0, size), encoding }
  }
}
