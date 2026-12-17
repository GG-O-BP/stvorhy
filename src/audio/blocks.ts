// Compare the actual float bits, including the sign of zero. A quiet input
// must never be mistaken for a rest or for a similar note.
export function sameSamples(a: Float32Array, b: Float32Array) {
  if (a === b) return true
  if (a.length !== b.length) return false
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length)
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

// Look up one candidate per block, then verify the entire input. A collision
// only costs another inference. No audio or predictions survive the import.
export function blockSources(left: Float32Array[], right?: Float32Array[]) {
  const candidates = new Map<number, number>()
  return left.map((block, i) => {
    const key = block[block.length >> 1]
    const prior = candidates.get(key)
    if (
      prior !== undefined &&
      sameSamples(block, left[prior]) &&
      (!right || sameSamples(right[i], right[prior]))
    )
      return prior
    candidates.set(key, i)
    return i
  })
}
