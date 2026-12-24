import { SR, midi, clamp, noteName, type Segment, type Song, type Track, type Cue } from '../../audio/core.ts'
import { linkedNotes } from '../score.ts'
import { piano } from '../piano.ts'
import { combine } from '../ensemble.ts'
import { mod } from '../tools/music.ts'
import { shiftedExcerpt, sequencePairs } from './alignment.ts'
import { csv } from './instruments.ts'
import { wave } from '../../audio/mix.ts'
import { signature, match } from '../../audio/match.ts'
import { notePositions } from '../notes.ts'
export type Piece = { label: string; range: Segment }
export type RunningOrder = { label: string; range: Segment; at: number; end: number }[]
const sample = (t: number) => Math.round(t * SR)
export function layout(pieces: Piece[], duration: number) {
  let n = 0
  const list: RunningOrder = []
  if (!pieces.length || pieces.length > 128) throw Error('1–128')
  for (const { label, range } of pieces) {
    const [a, b] = range
    if (!(a >= 0 && b >= a + 0.025 && b < duration + 0.001)) throw Error('구간을 확인하세요.')
    const first = sample(a),
      last = sample(b)
    const at = n / SR
    n += last - first
    if (n >= SR * 3600) throw Error('60 min')
    list.push({ label, range: [first / SR, last / SR], at, end: n / SR })
  }
  return list
}
export function cueAt(c: Cue, shift: (t: number) => number | undefined, limit: number) {
  const t = shift(c.t)
  if (t == null || t < 0 || t >= limit) return
  const bound = (x?: number) => {
    const y = x == null ? undefined : shift(x)
    return y != null && y >= 0 && y < limit ? y : undefined
  }
  const mapTimes = (a?: number[]) => {
    const list = a?.map(bound)
    if (list?.every((x) => x != null)) return list
  }
  const marks = mapTimes(c.marks),
    mora = c.mora?.map((m) => ({ roman: m.roman, offset: bound(c.t + m.offset) }))
  return {
    ...c,
    t,
    consonant: bound(c.consonant),
    vowel: bound(c.vowel),
    coda: bound(c.coda),
    melisma: mapTimes(c.melisma),
    marks,
    plannedEnd: marks && bound(c.plannedEnd),
    turns: mapTimes(c.turns),
    alignment: undefined,
    mora: mora?.every((m) => m.offset != null && m.offset >= t)
      ? mora.map((m) => ({ ...m, offset: m.offset! - t }))
      : undefined,
  } as Cue
}
export function rebuildCues(cues: Cue[], order: RunningOrder) {
  return order.flatMap(({ range: [a, b], at, end }) =>
    cues.flatMap((c) => {
      const remapped = cueAt(
        c,
        (x) => (sample(x) >= sample(a) && sample(x) < sample(b) ? at + Math.max(0, x - a) : undefined),
        end,
      )
      return remapped ? [remapped] : []
    }),
  )
}
export function rearrangeTrack(track: Track, order: RunningOrder) {
  const samples = new Float32Array(sample(order.at(-1)!.end))
  const frames: Track['frames'] = []
  for (const {
    range: [a, b],
    at,
  } of order) {
    const sub = shiftedExcerpt(track.samples, track.start, [a, b])
    const fade = Math.min(176, Math.floor(sub.length / 2))
    for (let i = 0; i < fade; i++) {
      const gain = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade)
      sub[i] *= gain
      sub[sub.length - 1 - i] *= gain
    }
    samples.set(sub, sample(at))
    for (const f of track.frames)
      if (sample(f.t) >= sample(a) && sample(f.t) < sample(b))
        frames.push({ ...f, t: at + Math.max(0, f.t - a) })
  }
  return { start: 0, samples, frames } satisfies Track
}
export function stageVersion(
  song: Song,
  order: RunningOrder,
  offset: number,
  target?: Track,
  rest: Track[] = [],
): Song {
  const guide = target ?? song.guide
  const duration = order.at(-1)!.end
  const channels = rest.map((t) => ({ samples: rearrangeTrack(t, order).samples, start: 0, gain: 0.7 }))
  if (song.backing)
    channels.push({
      samples: rearrangeTrack({ samples: song.backing, start: offset, frames: [] }, order).samples,
      start: 0,
      gain: 1,
    })
  return {
    name: song.name + ' · ↻',
    kind: '공연 편곡',
    uid: crypto.randomUUID(),
    duration,
    guide: guide && rearrangeTrack(guide, order),
    backing: channels.length ? combine(channels, duration).slice(0, sample(duration)) : undefined,
    lyrics: song.lyrics && { language: song.lyrics.language, cues: rebuildCues(song.lyrics.cues, order) },
  }
}
// Rebuild score parts independently. The active backing can already include
// the newly selected singer. It belongs in the original-bed export and is
// mixed with the other parts only when the player explicitly requests it.
export function stageScore(
  song: Song,
  order: RunningOrder,
  offset: number,
  part: number,
  tempo: number,
  shift: number,
  a4: number,
  includeBed = false,
) {
  const sheet = song.sheet
  if (!sheet?.parts[part]) throw Error('성부를 선택하세요.')
  const notesFor = linkedNotes(sheet, tempo, shift)
  const focus = sheet.parts[part],
    notes = notesFor(part)
  if (!notes.length) throw Error('성부의 음표와 생략한 마디를 확인하세요.')
  const lead = piano(notes, focus.name, a4).guide!
  const ownLyrics = notes.flatMap((n) => (n.text?.trim() ? [{ t: n.start, text: n.text }] : []))
  const lyrics =
    part !== sheet.selected && ownLyrics.length
      ? { language: song.lyrics?.language ?? 'ja', cues: ownLyrics }
      : song.lyrics
  const version = stageVersion(
    { ...song, lyrics, backing: includeBed ? song.backing : undefined },
    order,
    offset,
    lead,
  )
  version.name += ' · ' + focus.name
  let bed = version.backing
  for (const [index, voice] of sheet.parts.entries()) {
    if (index === part || voice.mute || !voice.gain) continue
    const other = notesFor(index)
    if (!other.length) continue
    const ref = piano(other, voice.name, a4).guide!
    const aligned = rearrangeTrack(ref, order).samples
    bed ??= new Float32Array(sample(version.duration))
    for (let i = 0; i < bed.length; i++) bed[i] += aligned[i] * voice.gain
  }
  if (bed) {
    let peak = 1
    for (const x of bed) peak = Math.max(peak, Math.abs(x))
    if (peak > 1) for (let i = 0; i < bed.length; i++) bed[i] /= peak
    version.backing = bed
  }
  return version
}
export function entryCues(version: Song, order: RunningOrder, a4 = 440) {
  const cue = new Float32Array(sample(version.duration))
  const starts = order.map(({ at, end, label }) => {
    const frame = version.guide?.frames.find((f) => f.t >= at && f.t < end && f.hz > 0 && !f.harmonic)
    const note = frame && Math.round(midi(frame.hz, a4))
    if (note != null && note >= 0 && note <= 127) {
      const sound = piano([{ note, start: 0, end: Math.min(0.35, end - at) }], '♪', a4).guide!
      cue.set(sound.samples.subarray(0, sample(end) - sample(at)), sample(at))
    }
    return [label, at, end, frame?.t, note == null ? '' : noteName(note)]
  })
  return { cue, starts }
}
export function stageFiles(
  version: Song,
  order: RunningOrder,
  a4 = 440,
  original?: { samples: Float32Array; offset: number },
) {
  const result: Record<string, Uint8Array> = {}
  const { guide, backing, duration } = version
  const text = (s: string) => new TextEncoder().encode(s)
  const { cue, starts } = entryCues(version, order, a4)
  if (guide) {
    const mix = combine(
      [
        { samples: guide.samples, start: 0, gain: 1 },
        ...(backing ? [{ samples: backing, start: 0, gain: 0.3 }] : []),
      ],
      duration,
    )
    result['01-focus.wav'] = wave(mix.subarray(0, sample(duration)))
    result['02-entries.wav'] = wave(cue)
  }
  if (backing) result['03-minus.wav'] = wave(backing)
  result['04-order.csv'] = text(
    csv([
      ['section', 'start_s', 'end_s', 'first_note_s', 'pitch', 'source_start_s', 'source_end_s'],
      ...starts.map((row, i) => [...row, ...order[i].range]),
    ]),
  )
  if (original)
    result['06-backing.wav'] = wave(
      rearrangeTrack({ samples: original.samples, start: original.offset, frames: [] }, order).samples,
    )
  if (version.lyrics?.cues.length) {
    result['05-lyrics.lrc'] = text(
      version.lyrics.cues
        .map((x) => {
          const ms = Math.round(x.t * 1000)
          return (
            '[' +
            String(Math.floor(ms / 60000)).padStart(2, '0') +
            ':' +
            String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
            '.' +
            String(ms % 1000).padStart(3, '0') +
            ']' +
            [x.original ?? x.text, x.kana ?? x.text, x.meaning ?? '']
              .map((t) => t.replace(/[\r\n|\t]/g, ' '))
              .join('|')
          )
        })
        .join('\n'),
    )
  }
  return result
}
export function parsePieces(json: string | undefined, duration: number) {
  try {
    const v = JSON.parse(json ?? '')
    if (
      !Array.isArray(v) ||
      !v.length ||
      v.length > 128 ||
      !v.every(
        (p) =>
          p &&
          typeof p.label === 'string' &&
          Array.isArray(p.range) &&
          p.range.length === 2 &&
          p.range.every(Number.isFinite),
      )
    )
      return
    layout(v, duration)
    return v as Piece[]
  } catch {
    return
  }
}
import type { Setting, Section, Assignment } from '../book.ts'
import { lessonBars } from '../tools/teaching.ts'
export type Version = { song: Song; setting: Setting }
export type Slot = { source: Segment; dest?: Segment; kind: 'notes' | 'signal' | 'manual' | 'gap' }
function mainAudio(v: Version) {
  return v.song.backing ? { samples: v.song.backing, start: v.setting.offset } : v.song.guide
}
export function measures(v: Version) {
  const { song, setting } = v
  if (song.sheet || song.pulse || song.groove) {
    const result = lessonBars(song, [0, song.duration], setting.tempo).map((x) => x.range)
    if (result.length) {
      if (result[0][0] > 0.025) result.unshift([0, result[0][0]])
      if (result.at(-1)![1] + 0.025 < song.duration) result.push([result.at(-1)![1], song.duration])
      return result
    }
  }
  const bar = 240 / (setting.bpm || 100)
  const bars = Array.from(
    { length: Math.ceil(song.duration / bar) },
    (_, i) => [bar * i, Math.min(song.duration, bar * (i + 1))] as Segment,
  )
  const last = bars.at(-1)
  if (last && bars.length > 1 && last[1] - last[0] < 0.025) {
    bars[bars.length - 2][1] = last[1]
    bars.pop()
  }
  return bars
}
export function versionSlots(a: Version, b: Version, adjust?: { shift: number; speed: number }) {
  const old = measures(a),
    next = measures(b)
  const fixes = new Map<number, number>()
  function motif(v: Version, bars: Segment[]) {
    const g = v.song.guide
    if (!g) return []
    const notes = notePositions(g.frames, [0, v.song.duration])
    return bars.map(([a, b], i) => {
      const value = notes.filter((n) => n.start >= a - 0.02 && n.start < b - 0.02).slice(0, 6)
      return value.length
        ? value.reduce((x, n) => x * 13 + mod(Math.round(n.pitch) - v.setting.key) + 1, 1)
        : -(i + 1)
    })
  }
  if (!adjust && a.song.guide && b.song.guide) {
    const x = motif(a, old),
      y = motif(b, next)
    for (const pair of sequencePairs(x, y, false)) if (x[pair.i] > 0) fixes.set(pair.i, pair.j)
  }
  let map = adjust
  if (!adjust && fixes.size < old.length) {
    const original = mainAudio(a),
      fresh = mainAudio(b)
    if (original && fresh && original.samples.length < SR * 1200 && fresh.samples.length < SR * 1200) {
      const result = match(signature(original.samples), signature(fresh.samples))
      if (result.timing) {
        const { offset, rate } = result.timing
        map = { shift: fresh.start - (offset + original.start) * rate, speed: rate }
      }
    }
  }
  return old.map((range, i): Slot => {
    const j = fixes.get(i)
    if (j != null) return { source: range, dest: next[j], kind: 'notes' }
    if (map && (!fixes.size || !!adjust)) {
      const [a0, b0] = range.map((t) => t * map!.speed + map!.shift)
      if (a0 >= -0.01 && a0 < b.song.duration && b0 > 0 && b0 <= b.song.duration + 0.025)
        return {
          source: range,
          dest: [Math.max(0, a0), Math.min(b.song.duration, b0)],
          kind: adjust ? 'manual' : 'signal',
        }
    }
    return { source: range, kind: 'gap' }
  })
}
export function timeIn(slots: Slot[], t: number, edge = false) {
  // Slots stay in source order even while the destination is being edited.
  let lo = 0,
    hi = slots.length
  while (lo < hi) {
    const k = (lo + hi) >> 1
    if (edge ? slots[k].source[1] + 1e-7 < t : slots[k].source[1] <= t) lo = k + 1
    else hi = k
  }
  const x = slots[lo]
  if (!x?.dest || (edge ? t <= x.source[0] : t < x.source[0])) return
  const [a, b] = x.source,
    [c, d] = x.dest
  return clamp(c + ((t - a) * (d - c)) / (b - a), c, d)
}
export function rangeIn(slots: Slot[], range: Segment): Segment | undefined {
  const a = timeIn(slots, range[0]),
    b = timeIn(slots, range[1], true)
  if (
    a == null ||
    b == null ||
    a >= b ||
    slots.some((x) => x.source[0] < range[1] && x.source[1] > range[0] && !x.dest)
  )
    return
  return [a, b]
}
export function seams(slots: Slot[], duration: number) {
  let last = 0
  for (const x of slots) {
    if (!x.dest) continue
    const [a, b] = x.dest
    if (!Number.isFinite(a + b) || a < last - 1e-6 || b - a < 0.025 || b > duration + 0.001) return false
    last = b
  }
  return true
}
export function transfers(a: Version, b: Version, slots: Slot[]) {
  const existing = b.song.lyrics?.cues ?? []
  return (a.song.lyrics?.cues ?? []).map((old, i) => {
    const moved = cueAt(old, (t) => timeIn(slots, t), b.song.duration)
    let conflict: Cue | undefined
    if (moved) {
      let low = 0,
        high = existing.length
      while (low < high) {
        const j = (low + high) >> 1
        if (existing[j].t < moved.t) low = j + 1
        else high = j
      }
      let best = 0.03
      for (const x of [existing[low - 1], existing[low]]) {
        if (x && Math.abs(x.t - moved.t) < best) {
          conflict = x
          best = Math.abs(x.t - moved.t)
        }
      }
    }
    return { i, old, moved, conflict }
  })
}
export function migrated(a: Version, b: Version, slots: Slot[], selected: Set<number>) {
  if (!seams(slots, b.song.duration)) throw Error('마디 순서와 간격을 확인하세요.')
  const selectedRows = transfers(a, b, slots).filter((x) => selected.has(x.i) && x.moved)
  const replace = new Set(selectedRows.map((x) => x.conflict))
  const cues = [
    ...(b.song.lyrics?.cues ?? []).filter((x) => !replace.has(x)),
    ...selectedRows.map((x) => x.moved!),
  ]
  cues.sort((x, y) => x.t - y.t)
  if (cues.some((x, i) => i > 0 && x.t - cues[i - 1].t < 0.001)) throw Error('가사 시각이 겹칩니다.')
  const next: Song = {
    ...b.song,
    uid: crypto.randomUUID(),
    student: undefined,
    lyrics: cues.length
      ? { language: b.song.lyrics?.language ?? a.song.lyrics?.language ?? 'ja', cues }
      : undefined,
  }
  // Retain the original guide on true translations only. A tempo change or an
  // omitted bar needs a guide recorded against the new timeline.
  const shift = slots[0]?.dest?.[0]
  if (
    !next.guide &&
    a.song.guide &&
    a.setting.key === b.setting.key &&
    a.setting.tempo === b.setting.tempo &&
    shift != null &&
    slots.every(({ source, dest }) => dest && source.every((t, i) => Math.abs(t + shift - dest[i]) < 0.001))
  ) {
    const g = a.song.guide
    next.guide = {
      samples: g.samples,
      start: g.start + shift,
      frames: g.frames.map((x) => ({ ...x, t: x.t + shift })),
    }
  }
  return next
}
export function noteSettings(rows: (Section | Assignment)[], version: Version, slots: Slot[], to: Setting) {
  return rows.flatMap((x) => {
    if (x.source !== version.song.uid) return []
    const scale = x.tempo / version.setting.tempo
    const prior: Segment = [x.range[0] * scale, x.range[1] * scale]
    const range = rangeIn(slots, prior)
    const label = 'goal' in x ? [x.goal, x.prompt, x.criteria].filter(Boolean).join(' · ') : x.label
    return [
      {
        source: x.id,
        label,
        prior,
        range,
        copy: range
          ? ({ ...to, id: crypto.randomUUID(), label, lead: 0, tail: 0, range } satisfies Section)
          : undefined,
      },
    ]
  })
}
