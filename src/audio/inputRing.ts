// One producer and one synchronous consumer. Only the producer claims a
// free slot. It never waits for the UI, even when the tab is backgrounded.
export function inputRing(both: boolean) {
  if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') return
  try {
    const count = 16,
      size = 512
    const busy = new Int32Array(new SharedArrayBuffer(count * 4))
    const block = new SharedArrayBuffer(count * size * 4 * (both ? 2 : 1))
    const channel = (i: number) => new Float32Array(block, i * size * 4, size)
    const slots = Array.from({ length: count }, (_, i) => ({
      pcm: channel(i),
      wet: both ? channel(i + count) : undefined,
    }))
    return { busy, slots }
  } catch {
    return
  }
}
