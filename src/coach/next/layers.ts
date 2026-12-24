import { SR, type Track, type Segment, noteName, type Song, clamp, midi } from '../../audio/core.ts'
import type { Summary } from '../../history.ts'
import { criteriaAtTempo, type Criteria } from '../criteria.ts'
import { layerKey } from '../tools/range.ts'
import { selectedFrames, voiced, percentile, corrected } from '../analysis.ts'
import { passages } from '../notes.ts'
import { phraseSlots } from './mora.ts'
import { checkGrid, type Grid, type Tier, type Entry } from '../textgrid.ts'
import type { LogItem } from '../tools/log.ts'
import { spectrum } from '../../audio/fft.ts'
import { source, synth } from '../acoustics.ts'
export const identifiedInput = (device?: string) =>
  !!device && !['default', 'communications', 'file', '외부 입력'].includes(device)
export function cellsOf(take: Summary, items: { take: Summary; song: Song }[]) {
  const key = layerKey(take)
  const out = [] as {
    note: number
    level: number
    vowel: string
    take: Summary
    r: Segment
    ring: number
    air: number
    clarity: number
    volume: number
  }[]
  if (!key) return out
  for (const { take: v, song } of items) {
    const track = song.student,
      c = v.conditions
    if (
      !c ||
      v.profile !== take.profile ||
      c.mixed ||
      c.intent === '무성' ||
      c.intent === '레이어' ||
      !track ||
      key !== layerKey(v) ||
      c.a4 !== take.conditions?.a4 ||
      v.role !== take.role
    )
      continue
    if (!identifiedInput(c.device) && take.id !== v.id) continue
    const fs = corrected(track.frames, v.edits ?? [], false, c.a4)
    const slots = phraseSlots(song, c.range)
    const snippets = passages(fs, c.range)
    let index = 0
    for (const piece of snippets) {
      const r: Segment = [piece.start, piece.end]
      const data = selectedFrames(fs, r)
      if (
        data.length < 6 ||
        data.some(
          (f) =>
            !voiced(f) ||
            f.leak ||
            f.peak >= -0.2 ||
            f.level < Math.max(c.gate, (c.input?.noise ?? -110) + 10),
        )
      )
        continue
      const middle = (piece.start + piece.end) / 2
      while (index < slots.length && slots[index].range[1] <= middle) index++
      const slot = slots[index]
      const vowel =
        slot && slot.range[0] <= middle && slot.m.vowel
          ? ('あいうえお'['aiueo'.indexOf(slot.m.vowel)] ?? '—') + (slot.origin === 'draft' ? '?' : '')
          : '—'
      const level = percentile(data.map((v) => v.level))
      out.push({
        vowel,
        note: Math.round(percentile(data.map((x) => midi(x.hz, c.a4)))),
        take: v,
        r,
        level: 5 * Math.floor(level / 5),
        volume: level,
        ring: percentile(data.map((v) => v.ring)),
        air: percentile(data.map((v) => v.air)),
        clarity: percentile(data.map((v) => v.clarity)),
      })
    }
  }
  return out
}
export function groupCells(rows: ReturnType<typeof cellsOf>) {
  const grouped = new Map<string, typeof rows>()
  for (const row of rows) {
    const k = row.note + '/' + row.level
    if (!grouped.has(k)) grouped.set(k, [])
    grouped.get(k)!.push(row)
  }
  return Array.from(grouped, ([key, items]) => ({
    key,
    items,
    note: items[0].note,
    level: items[0].level,
  })).sort((a, b) => b.note - a.note || b.level - a.level)
}
export const spread = (values: number[]) => {
  const valid = values.filter(Number.isFinite)
  if (!valid.length) return []
  return (valid.length === 1 ? [0.5] : [0.1, 0.5, 0.9]).map((k) => percentile(valid, k))
}
export function heatmap(track: Track, [a, b]: Segment, n: number, high: number, width = 480, height = 130) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width; i++) {
    const mid = (a + ((b - a) * (i + 0.5)) / width - track.start) * SR
    const bins = mid >= 0 && mid < track.samples.length ? spectrum(track.samples, mid, n) : undefined
    for (let j = 0; j < height; j++) {
      const u = ((height - 1 - j) * high * n) / (height * SR),
        v = ((height - j) * high * n) / (height * SR)
      let db = -140
      if (bins) for (let k = Math.floor(u); k < Math.ceil(v); k++) db = Math.max(db, bins[k] ?? -140)
      const x = clamp((db + 96) / 96, 0, 1),
        offset = 4 * (j * width + i)
      data[offset] = 8 + 245 * x * x * x
      data[offset + 1] = 29 + 218 * x
      data[offset + 2] = 38 + Math.sin(Math.PI * x * 0.9) * 136
      data[offset + 3] = 255
    }
  }
  return { data, width, height, dt: (b - a) / width, window: n / SR, bin: SR / n }
}
export const examplesVowel = [
  ['あ', 760, 1200],
  ['い', 330, 2300],
  ['う', 380, 1350],
  ['え', 520, 1950],
  ['お', 490, 900],
] as const
export function virtual(pitch: number, f1: number, f2: number, tilt = 6) {
  return synth({ ...source, pitch, width: 0, f1, f2, tilt })
}
function timed(name: string, domain: Segment, items: Entry[], point = false): Tier {
  return {
    name,
    kind: point ? 'TextTier' : 'IntervalTier',
    domain,
    items: items
      .filter((e) => e.a >= domain[0] && e.b <= domain[1] && e.a <= e.b && e.text)
      .sort((a, b) => a.a - b.a),
  }
}
// Praat does not permit colliding points or overlapping intervals within
// one tier. Use parallel lanes, retaining the original author and time.
export function lanes(tier: Tier): Tier[] {
  const lanes: Tier[] = []
  for (const e of [...tier.items].sort((a, b) => a.a - b.a)) {
    const next = lanes.find(
      (t) =>
        !t.items.length || (tier.kind === 'TextTier' ? t.items.at(-1)!.b < e.a : t.items.at(-1)!.b <= e.a),
    )
    if (next) next.items.push(e)
    else
      lanes.push({ ...tier, name: tier.name + (lanes.length ? ' / ' + (lanes.length + 1) : ''), items: [e] })
  }
  return lanes
}
export function songTiers(
  song: Song,
  logs: LogItem[],
  take?: Summary,
  spec: Criteria | undefined = take?.conditions?.criteria,
  tempo = take?.conditions?.tempo ?? 1,
) {
  const accepted = spec ? (criteriaAtTempo(spec, tempo).expression ?? []) : []
  const byAuthor = new Map<string, Entry[]>()
  // Technique examples are annotated on a particular performance. The only
  // song-wide gestures are the ones explicitly accepted in the rubric.
  for (const e of logs) {
    if (
      !song.uid ||
      !take ||
      e.source !== song.uid ||
      e.take !== take.id ||
      !e.text.trim() ||
      !(e.tempo > 0) ||
      !(e.range[1] > e.range[0]) ||
      !((e.tool === 'E03' && e.tag === '+') || (e.tool === 'N050' && e.tag === '♫'))
    )
      continue
    const name = 'Technique / ' + (e.author || 'self')
    const entries = byAuthor.get(name) ?? []
    const factor = e.tempo / tempo
    entries.push({ a: e.range[0] * factor, b: e.range[1] * factor, text: e.text })
    byAuthor.set(name, entries)
  }
  const domain: Segment = [0, song.duration]
  const cues = song.lyrics?.cues ?? []
  const units = phraseSlots(song, domain)
  const layers = [
    timed(
      'Mora',
      domain,
      units.map((x) => ({ a: x.range[0], b: x.range[1], text: x.m.kana })),
    ),
    timed(
      'Notes',
      domain,
      passages(song.guide?.frames ?? [], domain).map((n) => ({
        a: n.start,
        b: n.end,
        text: noteName(n.pitch),
      })),
    ),
    ...(['breath', 'alternate'] as const).map((k, i) =>
      timed(
        'Breath ' + (i ? 'B' : 'A'),
        domain,
        cues.filter((c) => c[k]).map((c) => ({ a: c.t, b: c.t, text: c[k]! })),
        true,
      ),
    ),
    timed(
      'Technique',
      domain,
      accepted.map((e) => ({ a: e.range[0], b: e.range[1], text: e.type })),
    ),
    ...Array.from(byAuthor, ([author, entries]) => timed(author, domain, entries)),
  ]
  return layers.flatMap(lanes)
}
export function gridSubset(grid: Grid, selected: number[]) {
  return checkGrid({ domain: grid.domain, tiers: grid.tiers.filter((_, i) => selected.includes(i)) })
}
export function combineTiers(grid: Grid, imports: Tier[]) {
  checkGrid(grid)
  const tiers = [...grid.tiers]
  let duplicates = 0,
    conflicts = 0
  for (const t of imports) {
    if (t.domain[0] < grid.domain[0] - 0.00001 || t.domain[1] > grid.domain[1] + 0.00001) throw Error('time')
    const signature = (v: Tier) =>
      JSON.stringify(
        v.items.filter((e) => e.text).map((e) => [Math.round(e.a * 1e7), Math.round(e.b * 1e7), e.text]),
      )
    if (
      tiers.some(
        (s) =>
          (s.name === t.name ||
            (s.name.startsWith(t.name + ' (') && /^\(\d+\)$/.test(s.name.slice(t.name.length + 1)))) &&
          s.kind === t.kind &&
          signature(s) === signature(t),
      )
    ) {
      duplicates++
      continue
    }
    let name = t.name,
      k = 1
    while (tiers.some((s) => s.name === name)) name = t.name + ' (' + ++k + ')'
    if (k > 1) conflicts++
    tiers.push({ ...t, name })
  }
  return { grid: checkGrid({ ...grid, tiers }), duplicates, conflicts }
}
