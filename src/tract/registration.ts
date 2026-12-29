import atlas from './atlas.json' with { type: 'json' }

export type Point = [number, number]
// A fixed drawing calibration, not speaker identification. Fit once on /u/.
// First align the rigid frame, then fit a smooth thin-plate residual including
// the lower teeth. All mobile contours share this map throughout a take.
const calibration = atlas.bank.u.shape
const point = (i: number): Point => [32 * calibration[2 * i], -32 * calibration[2 * i + 1]]
const rigid: Point[] = [
  ...[16, 17, 18, 19, 24].map(point),
  ...Array.from({ length: 6 }, (_, i): Point => [-166 + 4 * i, -6 + 45 * i]),
  point(7),
]
const drawing: Point[] = [
  [58, -47],
  [89, -51],
  [112, -45],
  [134, -23],
  [165, 20],
  ...Array.from({ length: 6 }, (_, i): Point => [-163 + 3.5 * i, -4 + 45 * i]),
  [-88, 45],
]
const dot = (row: number[], values: number[]) => row.reduce((a, v, i) => a + v * values[i], 0)
function solve(matrix: number[][], values: Point[]) {
  const rows = matrix.map((r, i) => [...r, ...values[i]])
  const n = rows.length
  for (let i = 0; i < n; i++) {
    let p = i
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[p][i])) p = j
    const pivot = rows[p][i]
    if (Math.abs(pivot) < 1e-12) throw Error('Degenerate tract landmarks')
    ;[rows[i], rows[p]] = [rows[p], rows[i]]
    for (let k = i; k < n + 2; k++) rows[i][k] /= pivot
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const factor = rows[j][i]
        for (let k = i; k < n + 2; k++) rows[j][k] -= factor * rows[i][k]
      }
  }
  const a = rows.map((row) => row[n]),
    b = rows.map((row) => row[n + 1])
  return (r: number[]): Point => [dot(r, a), dot(r, b)]
}
const plane = ([x, y]: Point) => [1, x / 100, y / 100]
const columns = [0, 1, 2].map((j) => rigid.map((p) => plane(p)[j]))
const fit = solve(
  columns.map((col) => columns.map((c) => dot(col, c))),
  columns.map((col) => [
    dot(
      col,
      drawing.map((p) => p[0]),
    ),
    dot(
      col,
      drawing.map((p) => p[1]),
    ),
  ]),
)
const anchors = [...rigid, point(52), point(54)].map((p) => fit(plane(p)))
const dest: Point[] = [...drawing, [157, 47], [162, 66]]
function basis([x, y]: Point) {
  return [
    ...anchors.map(([a, b]) => {
      const r = ((a - x) ** 2 + (b - y) ** 2) / 10000
      return r > 0 ? r * Math.log(r) : 0
    }),
    ...plane([x, y]),
  ]
}
const residual = solve(
  [...anchors.map(basis), ...[0, 1, 2].map((i) => [...anchors.map((p) => plane(p)[i]), 0, 0, 0])],
  [...dest.map(([x, y], i): Point => [x - anchors[i][0], y - anchors[i][1]]), [0, 0], [0, 0], [0, 0]],
)
export function register(x: number, y: number): Point {
  const p = fit(plane([32 * x, -32 * y]))
  const [dx, dy] = residual(basis(p))
  return [Math.round((p[0] + dx) * 10) / 10, Math.round((p[1] + dy) * 10) / 10]
}
