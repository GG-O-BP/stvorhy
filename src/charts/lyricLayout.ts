import { clamp, frameIndex, type Cue, type Frame } from '../audio/core.ts'
import { percentile, voiced } from '../coach/analysis.ts'
import { currentCue } from '../phrase.ts'

export type CueBox = { x: number; y: number; half: number; cue: Cue; current: boolean }

const targetSize = 24
const halfTarget = targetSize / 2

// A consonant may be unvoiced, and a single frame can be an octave off.
// Estimate a height only for the label, never for the pitch trace.
function lyricPitches(cues: Cue[], frames: Frame[]) {
  const pitches: { i: number; hz: number; note?: Frame }[] = []
  for (let i = 0; i < cues.length; i++) {
    const t = cues[i].t
    const end = Math.min(t + 0.2, cues[i + 1]?.t ?? Infinity)
    const samples: Frame[] = []
    for (let j = frameIndex(frames, t); j < frames.length && frames[j].t < end; j++) {
      const f = frames[j]
      if (voiced(f)) samples.push(f)
    }
    if (!samples.length) continue
    const hz = percentile(samples.map((f) => f.hz))
    // Only a sustained pitch can receive a pointer. Attach it to a
    // measured point, never to an inferred height or a gap.
    let note: Frame | undefined
    let first = 0
    for (let j = 0; j < samples.length; j++) {
      if (j && samples[j].t - samples[j - 1].t > 0.04) first = j
      if (Math.abs(Math.log2(samples[j].hz / hz)) > 1 / 12) first = j + 1
      else if (samples[j].t - samples[first].t >= 0.06) {
        note = samples[(first + j) >> 1]
        break
      }
    }
    pitches.push({ i, hz, note })
  }
  return pitches
}

type LyricPitches = ReturnType<typeof lyricPitches>
type NoteLinks = Map<Cue, { t: number; y: number }>
function lyricHeights(cues: Cue[], pitches: LyricPitches, y: (hz: number) => number, links: NoteLinks) {
  if (!pitches.length) return []
  const anchors = pitches.map(({ i, hz }) => ({ i, height: y(hz) }))
  let prior = anchors[0]
  const heights = new Array<number>(cues.length).fill(prior.height, 0, prior.i + 1)
  for (let k = 1; k < anchors.length; k++) {
    const { i, height } = anchors[k]
    const next = anchors[k + 1]
    // Skip an isolated jump of more than two rows beyond both neighbours.
    // Sustained changes of register keep their own height.
    if (
      next &&
      cues[i].t - cues[prior.i].t <= 1.5 &&
      cues[next.i].t - cues[i].t <= 1.5 &&
      (height < Math.min(prior.height, next.height) - 2 * targetSize ||
        height > Math.max(prior.height, next.height) + 2 * targetSize)
    ) {
      const note = pitches[k].note
      if (note) links.set(cues[i], { t: note.t, y: y(note.hz) })
      continue
    }
    // Interpolate missing runs by onset time. At either end, carry the
    // nearest supported height even if it is outside the visible window.
    const start = cues[prior.i].t
    for (let j = prior.i + 1; j < i; j++) {
      const fraction = (cues[j].t - start) / (cues[i].t - start)
      heights[j] = prior.height + (height - prior.height) * fraction
    }
    heights[i] = height
    prior = anchors[k]
  }
  return heights.fill(prior.height, prior.i + 1)
}

type Slot = { x: number; y: number; half: number; hidden: boolean }
type Scale = { width: number; span: number; top: number; bottom: number }
type Measure = (text: string) => number
type View = { start: number; end: number; left: number; right: number; top: number; bottom: number }
export type CueLayout = Scale & {
  slots: Slot[]
  links: NoteLinks
  shift: number
  active: number
  paint: CueBox[]
  targets: CueBox[]
}
// The chart owns this cache for one set of guide frames and cue timings.
// Pitch range and font changes only invalidate the screen geometry.
export type CueCache = { pitches?: LyricPitches; lyrics?: CueLayout }

function overlaps(a: Slot | CueBox, b: Slot | CueBox) {
  return Math.abs(a.x - b.x) < a.half + b.half - 1e-6 && Math.abs(a.y - b.y) < targetSize - 1e-6
}

// A tight run can borrow up to a glyph of horizontal space either way.
// Average the earliest and latest feasible positions to keep the run
// centred on its notes. Try a single line before staggering the letters.
const glyph = 14
function fitRun(slots: Slot[], first: number, end: number, width: number) {
  const left = Math.max(slots[first].half, (slots[first - 1]?.x ?? -Infinity) + halfTarget / 2)
  const right = (slots[end]?.x ?? Infinity) - halfTarget / 2
  const earliest: number[] = []
  for (const gap of [width, width / 2, width / 3]) {
    let min = left
    let i = first
    for (; i < end; i++) {
      min = Math.max(min, slots[i].x - slots[i].half)
      if (min > Math.min(slots[i].x + glyph, right)) break
      earliest[i - first] = min
      min += gap
    }
    if (i < end) continue
    let max = right
    for (let j = end - 1; j >= first; j--) {
      max = Math.min(max, slots[j].x + glyph)
      const min = earliest[j - first]
      let x = (min + max) / 2
      if (gap < width && j + 1 < end) {
        // In a long run, use spare room to keep consecutive syllables
        // on the same line wherever the earlier ones can still fit.
        const next = slots[j + 1].x
        x = Math.min(x, next - (next - width >= min ? width : gap))
      }
      slots[j].x = x
      max -= gap
    }
    return
  }
}

// If neighbours still need different rows, start from a common baseline
// for nearly equal pitches. Small variations then cost no extra row.
function alignRun(slots: Slot[], from: number, end: number) {
  while (from < end) {
    let low = slots[from].y,
      high = low
    let i = from + 1
    for (; i < end; i++) {
      const { x, y, half } = slots[i]
      const prev = slots[i - 1]
      if (x - prev.x >= half + prev.half || Math.max(high, y) - Math.min(low, y) > halfTarget) break
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
    const line = Math.min(low + 3, (low + high) / 2)
    while (from < i) slots[from++].y = line
  }
}

function spaceSyllables(slots: Slot[]) {
  for (let first = 0; first < slots.length;) {
    let end = first + 1
    let crowded = false
    let width = slots[first].half * 2
    while (end < slots.length) {
      const a = slots[end - 1],
        b = slots[end]
      if (
        a.half > glyph ||
        b.half > glyph ||
        b.x - a.x >= targetSize + halfTarget ||
        Math.abs(b.y - a.y) >= targetSize
      )
        break
      width = Math.max(width, 2 * b.half)
      crowded ||= overlaps(a, b)
      end++
    }
    if (crowded) {
      fitRun(slots, first, end, width)
      alignRun(slots, first, end)
    }
    first = end
  }
}

// Resolve collisions in song coordinates. Neither the playhead nor the
// departure of the leftmost syllable can move the remaining labels.
function lyricSlots(
  measure: Measure,
  cues: Cue[],
  heights: number[],
  links: NoteLinks,
  { top, bottom, width, span }: Scale,
) {
  const offset = bottom - top < 85 ? 16 : 21
  const px = width / span
  const widths = new Map<string, number>()
  const slots: Slot[] = []
  // Give long readings a continuous stretch of space before fitting single
  // syllables around them. Equal lengths keep their original order.
  const order = cues.map((_, i) => i).sort((a, b) => cues[b].text.length - cues[a].text.length)
  for (const i of order) {
    const { t, text } = cues[i]
    let half = widths.get(text)
    if (half == null) {
      half = clamp(measure(text) / 2 + 5, halfTarget, width / 2)
      widths.set(text, half)
    }
    const anchor = Math.min(0.08, 0.4 * ((cues[i + 1]?.t ?? Infinity) - t))
    const x = t * px + Math.max(anchor * px, half)
    let above = (heights[i] ?? top) - offset
    const link = links.get(cues[i])
    if (link) {
      // Keep the label on the phrase side of a large leap, moving at most
      // a row and a half towards the actual pitch.
      const reach = targetSize * 1.5
      above =
        link.y < above ? Math.max(above - reach, link.y + offset) : Math.min(above + reach, link.y - offset)
    }
    slots[i] = { x, y: clamp(above, top + halfTarget, bottom - halfTarget), half, hidden: true }
  }
  spaceSyllables(slots)
  // Leave the trace clear when a high note has no space for a second row above it.
  const offsets = heights.length
    ? [0, -targetSize, -2 * targetSize, 2 * targetSize, targetSize]
    : [0, targetSize, 2 * targetSize]
  // Each target occupies all the 32 px columns that it intersects.
  const columns = new Map<number, Slot[]>()
  for (const i of order) {
    const slot = slots[i]
    const { x, half, y: above } = slot
    const first = Math.floor((x - half) / 32)
    const last = Math.floor((x + half) / 32)
    candidates: for (const dy of offsets) {
      const yy = above + dy
      if (!(yy >= top + 11 && yy <= bottom - 11)) continue
      slot.y = yy
      for (let k = first; k <= last; k++) {
        if (columns.get(k)?.some((other) => overlaps(slot, other))) continue candidates
      }
      for (let k = first; k <= last; k++) {
        const column = columns.get(k)
        if (column) column.push(slot)
        else columns.set(k, [slot])
      }
      slot.hidden = false
      break
    }
    if (slot.hidden) slot.y = above
  }
  return slots
}

export function placeLyrics(
  cues: Cue[],
  frames: Frame[],
  measure: Measure,
  y: (hz: number) => number,
  { start, end, left, right, top, bottom }: View,
  highlight: number,
  cache?: CueCache,
) {
  const width = right - left,
    span = end - start
  let layout = cache?.lyrics
  if (
    !layout ||
    Math.abs(layout.width - width) > 1e-6 ||
    Math.abs(layout.span - span) > 1e-8 ||
    layout.top !== top ||
    layout.bottom !== bottom
  ) {
    // Short plots need room for two rows even when notes sit in the middle.
    const links: NoteLinks = new Map()
    let heights: number[] = []
    if (bottom - top >= 3 * targetSize) {
      const pitches = cache?.pitches ?? lyricPitches(cues, frames)
      if (cache) cache.pitches = pitches
      heights = lyricHeights(cues, pitches, y, links)
    }
    const scale = { width, span, top, bottom }
    const slots = lyricSlots(measure, cues, heights, links, scale)
    layout = { ...scale, slots, links, shift: NaN, active: -1, paint: [], targets: [] }
    if (cache) cache.lyrics = layout
  }
  const shift = left - start * (layout.width / layout.span)
  if (layout.shift !== shift || layout.active !== highlight) {
    const paint: CueBox[] = []
    const { slots } = layout
    let clipped = false
    function label(i: number, current: boolean) {
      const { x, y, half, hidden } = slots[i]
      if (hidden && !current) return
      const xx = clamp(x + shift, left + half, right - half)
      const box = { x: xx, y, half, cue: cues[i], current }
      // Only clipping and an otherwise hidden current syllable can
      // introduce new overlaps. Suppress conflicts without moving labels.
      clipped ||= hidden || xx !== x + shift
      if (!clipped || !paint.some((other) => overlaps(box, other))) paint.push(box)
    }
    if (highlight >= 0) label(highlight, true)
    for (let i = Math.max(0, currentCue(cues, start)); i < cues.length && cues[i].t < end; i++) {
      if (cues[i].t >= start && i !== highlight) label(i, false)
    }
    layout.shift = shift
    layout.active = highlight
    layout.paint = paint
    layout.targets = highlight < 0 ? paint : paint.slice().sort((a, b) => a.cue.t - b.cue.t)
  }
  return layout
}
