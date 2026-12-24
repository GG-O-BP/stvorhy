import FFT from 'fft.js'
import binary from './pffft.generated.ts'

// PFFFT packs Nyquist into Im(DC). Only the non-redundant half crosses
// the boundary. Each worker shares one aligned workspace per real FFT size.
interface Exports {
  memory: WebAssembly.Memory
  _initialize(): void
  pffft_new_setup(n: number, complex: number): number
  pffft_aligned_malloc(bytes: number): number
  pffft_transform_ordered(setup: number, input: number, output: number, work: number, inverse: number): void
}
function load() {
  try {
    const native = Uint8Array as typeof Uint8Array & { fromBase64?(text: string): Uint8Array<ArrayBuffer> }
    // Select the decoder first. Referencing the literal from both branches
    // would inline a second copy of the entire module into every worker.
    const decode = native.fromBase64 ?? ((text: string) => Uint8Array.from(atob(text), (x) => x.charCodeAt(0)))
    const bytes = decode(binary)
    const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Exports
    wasm._initialize()
    return wasm
  } catch {
    return undefined
  }
}
const wasm = load()
const plans = new Map<number, RealFFT>()
class RealFFT {
  private fallback?: FFT
  private setup = 0
  private ptr = 0
  private data!: Float32Array
  private scratch?: Float32Array
  private n: number
  constructor(n: number) {
    this.n = n
    if (wasm && n >= 32 && n <= 32768 && !(n & (n - 1))) {
      this.setup = wasm.pffft_new_setup(n, 0)
      this.ptr = wasm.pffft_aligned_malloc(8 * n)
      if (this.ptr && this.setup) {
        this.data = new Float32Array(wasm.memory.buffer, this.ptr, n)
        return
      }
    }
    this.fallback = new FFT(n)
    this.scratch = new Float32Array(n * 2)
  }
  // A later, larger plan can grow the shared module's linear memory.
  private view() {
    if (!this.data.byteLength) this.data = new Float32Array(wasm!.memory.buffer, this.ptr, this.n)
    return this.data
  }
  private run(inverse: number) {
    wasm!.pffft_transform_ordered(this.setup, this.ptr, this.ptr, this.ptr + this.data.byteLength, inverse)
  }
  realTransform(z: Float32Array, x: Float32Array) {
    if (this.fallback) return this.fallback.realTransform(z, x)
    const buf = this.view()
    buf.set(x)
    this.run(0)
    z.set(buf)
    z[buf.length] = buf[1]
    z[1] = z[buf.length + 1] = 0
  }
  inverse(out: Float32Array, z: Float32Array) {
    if (this.fallback) {
      this.fallback.completeSpectrum(z)
      this.fallback.inverseTransform(this.scratch!, z)
      for (let i = 0; i < out.length; i++) out[i] = this.scratch![2 * i]
      return
    }
    const buf = this.view()
    buf.set(z.subarray(0, buf.length))
    buf[1] = z[buf.length]
    this.run(1)
    const scale = 1 / buf.length
    for (let i = 0; i < buf.length; i++) out[i] = buf[i] * scale
  }
}
export function realFFT(n: number) {
  if (!plans.has(n)) plans.set(n, new RealFFT(n))
  return plans.get(n)!
}
