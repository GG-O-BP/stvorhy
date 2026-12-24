export async function drawSheet(el: HTMLCanvasElement, file: File, page: number) {
  if (file.size > 32 * 1024 * 1024) throw Error('32 MB')
  const ctx = el.getContext('2d', { willReadFrequently: true })!
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
    pdf.GlobalWorkerOptions.workerSrc = (
      await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ).default
    const job = pdf.getDocument({ data: await file.arrayBuffer(), maxImageSize: 16e6, enableXfa: false })
    try {
      const doc = await job.promise,
        sheet = await doc.getPage(page)
      const base = sheet.getViewport({ scale: 1 }),
        viewport = sheet.getViewport({ scale: Math.min(1650 / base.width, 2200 / base.height) })
      el.width = viewport.width
      el.height = viewport.height
      await sheet.render({ canvas: el, viewport }).promise
    } finally {
      await job.destroy()
    }
  } else {
    const image = await createImageBitmap(file)
    const scale = Math.min(1, 1650 / image.width, 2200 / image.height)
    el.width = image.width * scale
    el.height = image.height * scale
    ctx.drawImage(image, 0, 0, el.width, el.height)
    image.close()
  }
}
import { staffDraft } from '../tools/arrange.ts'
import { checkScore, type Sheet, type Mark } from '../score.ts'

export function deskew(data: Uint8ClampedArray, w: number, h: number) {
  const ink: number[] = []
  const skip = Math.max(1, Math.ceil(Math.sqrt((w * h) / 220000)))
  for (let y = 0; y < h; y += skip)
    for (let x = 0; x < w; x += skip) {
      const i = (y * w + x) * 4
      if (data[i + 3] > 100 && data[i] + data[i + 1] + data[i + 2] < 390) ink.push(x, y)
    }
  if (ink.length < 40) return 0
  const counts = new Uint32Array(Math.ceil(h + 2 * w + 8))
  let best = 0,
    angle = 0
  for (let j = -120; j <= 120; j++) {
    const slope = Math.tan((Math.PI * j) / 1800)
    counts.fill(0)
    let score = 0
    for (let i = 0; i < ink.length; i += 2) {
      const row = Math.round(w + ink[i + 1] - ink[i] * slope)
      score += counts[row]++
    }
    if (score > best) {
      best = score
      angle = -j / 10
    }
  }
  return angle || 0
}
export type StaffMark = {
  x: number
  y: number
  note: number
  part: number
  bar: number
  beats: number
  kind: 'note' | 'rest' | 'unknown'
  checked: boolean
}
export function detected(data: Uint8ClampedArray, w: number, h: number) {
  const groups = staffDraft(data, w, h)
  return groups.flatMap((row, part) => {
    const { top, d } = row[0]
    const bars: number[] = []
    let prior = -1
    for (let x = 0; x < w; x++) {
      let ink = 0
      for (let j = 0; j <= 4 * d; j++) {
        const k = 4 * ((Math.round(top) + j) * w + x)
        if (data[k + 3] > 100 && data[k] + data[k + 1] + data[k + 2] < 390) ink++
      }
      if (ink >= d * 3.8 && x > row[0].x + d && !row.some((p) => Math.abs(x - p.x) < 0.9 * d)) {
        if (prior < 0 || x - prior > 2 * d) bars.push(x)
        prior = x
      }
    }
    return row.map((v): StaffMark => ({
      x: v.x,
      y: v.y,
      note: v.note,
      part,
      bar: bars.filter((x) => x < v.x).length,
      beats: 1,
      kind: 'note',
      checked: false,
    }))
  })
}
export function countBars(markers: StaffMark[], meter: number) {
  const map = new Map<string, { part: number; bar: number; beats: number; review: boolean }>()
  for (const n of markers) {
    const key = n.part + '/' + n.bar
    const item = map.get(key) ?? { part: n.part, bar: n.bar, beats: 0, review: false }
    if (n.kind !== 'unknown') item.beats += n.beats
    if (!n.checked || n.kind === 'unknown') item.review = true
    map.set(key, item)
  }
  // A missing measure in any part needs a human decision, including a
  // trailing rest. Do not shorten the part or silently add a silent bar.
  const last = markers.reduce((v, x) => Math.max(v, x.bar), -1)
  for (const part of new Set(markers.map((x) => x.part))) {
    for (let bar = 0; bar <= last; bar++) {
      const key = part + '/' + bar
      if (!map.has(key)) map.set(key, { part, bar, beats: 0, review: true })
    }
  }
  return Array.from(map.values())
    .map((x) => ({ ...x, off: Math.abs(x.beats - meter) > 1e-5 }))
    .sort((a, b) => a.part - b.part || a.bar - b.bar)
}
export function imageScore(
  title: string,
  marks: StaffMark[],
  meter: number,
  bpm: number,
  fifths: number,
  confirm: boolean,
) {
  const bars = countBars(marks, meter)
  if (!confirm || !marks.length || bars.some((b) => b.off || b.review)) return
  const parts: Sheet['parts'] = []
  for (const i of Array.from(new Set(bars.map((v) => v.part))).sort((a, b) => a - b)) {
    const notes: Mark[] = []
    const rows = bars.filter((v) => v.part === i)
    for (const [k, bar] of rows.entries()) {
      if (bar.bar !== k) return
      let pos = k * meter
      for (const v of marks.filter((v) => v.part === i && v.bar === bar.bar).sort((a, b) => a.x - b.x)) {
        if (v.kind === 'note') notes.push({ note: v.note, start: pos, end: pos + v.beats })
        pos += v.beats
      }
    }
    if (!notes.length || notes.length > 5000) return
    parts.push({ name: '#' + (i + 1), notes, gain: 0.65 })
  }
  const barlines = Array.from({ length: bars.at(-1)!.bar + 2 }, (_, i) => i * meter)
  return checkScore({
    title,
    parts,
    selected: 0,
    barlines,
    meter: [meter, 4],
    fifths,
    tempo: [{ at: 0, bpm }],
  })
}
export function correctPage(from: HTMLCanvasElement, angle: number, crop: [number, number, number, number]) {
  const w = from.width,
    h = from.height
  const canvas = document.createElement('canvas')
  const [x, y, end, bottom] = crop
  canvas.width = Math.max(1, Math.round(((end - x) * w) / 100))
  canvas.height = Math.max(1, Math.round(((bottom - y) * h) / 100))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.translate(w / 2 - (x * w) / 100, h / 2 - (y * h) / 100)
  ctx.rotate((angle * Math.PI) / 180)
  ctx.drawImage(from, -w / 2, -h / 2)
  return canvas
}
