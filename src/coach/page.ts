export type XY = [number, number]
export const actions = ['책갈피', '오디오', '연습 구간', '기준음', '메트로놈', '과제'] as const
export type Ink = { page: number; color: number; points: XY[] }
export type Pin = {
  page: number
  point: XY
  title: string
  action: (typeof actions)[number]
  value: number
  end: number
  task?: string
}
export type PaperFile = {
  id: string
  source: string
  name: string
  t: number
  page: number
  sharedInk?: Ink[]
  ink?: Ink[]
  pins?: Pin[]
  tempo?: number
}
const coord = (p: XY) =>
  Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 10000)
const page = (n: number) => Number.isInteger(n) && n > 0 && n < 1e6
export function validPaper(f: PaperFile) {
  return (
    [f.name, f.source, f.id].every((v) => typeof v === 'string') &&
    Number.isFinite(f.t) &&
    page(f.page) &&
    (f.tempo == null || (Number.isFinite(f.tempo) && f.tempo > 0 && f.tempo <= 4)) &&
    [f.ink, f.sharedInk].every(
      (layer) =>
        !layer ||
        (Array.isArray(layer) &&
          layer.every(
            (i) =>
              page(i.page) &&
              [0, 1, 2].includes(i.color) &&
              Array.isArray(i.points) &&
              i.points.length <= 6000 &&
              i.points.every(coord),
          )),
    ) &&
    (!f.pins ||
      (Array.isArray(f.pins) &&
        f.pins.every(
          (p) =>
            page(p.page) &&
            coord(p.point) &&
            actions.includes(p.action) &&
            typeof p.title === 'string' &&
            p.title.length <= 80 &&
            Number.isFinite(p.end) &&
            Number.isFinite(p.value) &&
            p.value >= 0 &&
            (p.action !== '기준음' || (Number.isInteger(p.value) && p.value >= 21 && p.value <= 108)) &&
            (p.action !== '메트로놈' || (p.value >= 40 && p.value <= 220)) &&
            (p.action !== '책갈피' || page(p.value)) &&
            (!p.task || typeof p.task === 'string'),
        )))
  )
}
