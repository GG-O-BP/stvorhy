import type { Signature } from './match.ts'

// Memory-restricted multiscale DTW (Prätzlich, Driedger & Müller, 2016).
// A small frame grid supplies monotone anchors for the next resolution.
// Never allocate a full track-by-track similarity matrix.
type Anchor = [number, number]
function align(
  a: Signature,
  b: Signature,
  start: Anchor,
  end: Anchor,
  scale: number,
  shift: number,
): Anchor[] {
  const rows = Math.ceil((end[0] - start[0]) / scale) + 1,
    cols = Math.ceil((end[1] - start[1]) / scale) + 1
  // A path that hugs an edge (long rests, repeated notes) may have no
  // internal anchor. Split that rectangle before allocating its cost grid.
  if (rows > 129 || cols > 129) {
    const mid: Anchor = [Math.floor((start[0] + end[0]) / 2), Math.floor((start[1] + end[1]) / 2)]
    return align(a, b, start, mid, scale, shift).concat(align(a, b, mid, end, scale, shift))
  }
  const move = new Uint8Array(rows * cols)
  const cost = new Float64Array(cols)
  cost.fill(Infinity)
  for (let row = 0; row < rows; row++) {
    const i = Math.min(start[0] + row * scale, end[0])
    let diagonal = row === 0 ? 0 : Infinity
    for (let col = 0; col < cols; col++) {
      const j = Math.min(start[1] + col * scale, end[1])
      let diff = 1
      for (let k = 0; k < 12; k++) diff -= a.chroma[i * 12 + ((k + shift + 12) % 12)] * b.chroma[j * 12 + k]
      const local = Math.max(0, diff) + 0.25 * Math.abs(a.attack[i] - b.attack[j])
      const up = cost[col],
        left = col ? cost[col - 1] : Infinity
      const best = Math.min(diagonal, up + 0.16, left + 0.16)
      move[row * cols + col] = best === diagonal ? 0 : best === up + 0.16 ? 1 : 2
      cost[col] = best + local
      diagonal = up
    }
  }
  const path: Anchor[] = []
  for (let r = rows - 1, c = cols - 1; r > 0 || c > 0;) {
    path.push([Math.min(start[0] + r * scale, end[0]), Math.min(start[1] + c * scale, end[1])])
    const d = move[r * cols + c]
    if (d !== 1) c--
    if (d !== 2) r--
  }
  return path.reverse()
}
export function warpPath(
  a: Signature,
  b: Signature,
  line: { rate: number; intercept: number; shift: number },
) {
  const first = Math.max(0, Math.ceil(-line.intercept / line.rate))
  const last = Math.min(a.attack.length - 1, Math.floor((b.attack.length - 1 - line.intercept) / line.rate))
  if (last - first < 32) return []
  const source = (i: number) => Math.round(i * line.rate + line.intercept)
  let anchors: Anchor[] = [
    [first, source(first)],
    [last, source(last)],
  ]
  let scale = 1
  while ((last - first) / scale > 128) scale *= 4
  for (; scale >= 1; scale /= 4) {
    const path: Anchor[] = [anchors[0]]
    for (let k = 1; k < anchors.length; k++) {
      const lo = anchors[k - 1],
        hi = anchors[k]
      const section = align(a, b, lo, hi, scale, line.shift)
      let prior = lo
      for (const p of section) {
        if (
          scale === 1 ||
          (Math.max(p[0] - prior[0], p[1] - prior[1]) >= scale * 24 &&
            hi[0] - p[0] >= scale &&
            hi[1] - p[1] >= scale)
        ) {
          path.push(p)
          prior = p
        }
      }
      if (scale > 1) path.push(hi)
    }
    anchors = path
  }
  return anchors
}
