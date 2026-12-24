import { ui } from '../i18n/index.ts'
import { clamp, SR, type Song } from '../audio/core.ts'
import { piano, type Tone } from './piano.ts'

// Score positions use quarter notes. Convert to seconds after all conductor
// and voice tracks have been read, including tempo changes in held notes.
export type Mark = Tone & { hold?: boolean; chord?: string; grace?: number[] }
export type Staff = { name: string; notes: Mark[]; gain: number; mute?: boolean }
export const signatures = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#']
export const minors = ['Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m']
export type Sheet = {
  fifths?: number
  minor?: boolean
  clef?: 'treble' | 'bass'
  title: string
  meter: [number, number]
  // Positions in quarter notes. MusicXML can contain an anacrusis or an irregular final bar.
  barlines?: number[]
  changes?: { at: number; meter: [number, number] }[]
  omitted?: number[]
  sync?: { beat: number; time: number; locked?: boolean }[]
  tempo: { at: number; bpm: number }[]
  parts: Staff[]
  selected: number
}
export function newScore(bpm: number): Sheet {
  return {
    title: '새 악보',
    meter: [4, 4],
    selected: 0,
    tempo: [{ at: 0, bpm }],
    parts: [
      {
        name: '선율',
        gain: 0.6,
        notes: [60, 62, 64, 60].map((note, i) => ({ note, start: i, end: i + 1, text: 'あ' })),
      },
    ],
  }
}
const bad = () => Error('음표와 박자, 템포가 올바른 MIDI 또는 MusicXML 파일을 확인하세요.')
export function checkScore(s: Sheet) {
  if (
    !s ||
    typeof s.title !== 'string' ||
    (s.fifths != null && (!Number.isInteger(s.fifths) || Math.abs(s.fifths) > 6)) ||
    (s.clef != null && !['treble', 'bass'].includes(s.clef)) ||
    !Number.isInteger(s.selected) ||
    !s.parts[s.selected] ||
    s.parts.length > 64 ||
    !Number.isInteger(s.meter[0]) ||
    s.meter[0] < 1 ||
    s.meter[0] > 32 ||
    ![1, 2, 4, 8, 16, 32].includes(s.meter[1]) ||
    (s.barlines != null &&
      (!Array.isArray(s.barlines) ||
        s.barlines.length > 20001 ||
        s.barlines[0] !== 0 ||
        s.barlines.some((x, i) => !Number.isFinite(x) || x > 20032 || (i > 0 && x <= s.barlines![i - 1])))) ||
    (s.changes != null &&
      (!Array.isArray(s.changes) ||
        s.changes.length > 20000 ||
        s.changes.some(
          (x, i) =>
            !Number.isFinite(x.at) ||
            x.at < 0 ||
            x.at > 20000 ||
            (i > 0 && x.at <= s.changes![i - 1].at) ||
            !Number.isInteger(x.meter[0]) ||
            x.meter[0] < 1 ||
            x.meter[0] > 32 ||
            ![1, 2, 4, 8, 16, 32].includes(x.meter[1]),
        ))) ||
    (s.omitted != null &&
      (!Array.isArray(s.omitted) ||
        s.omitted.length > 20000 ||
        s.omitted.some(
          (n, i) => !Number.isSafeInteger(n) || n < 0 || n >= 20000 || (!!i && n <= s.omitted![i - 1]),
        ))) ||
    (s.sync != null &&
      (!Array.isArray(s.sync) ||
        s.sync.length > 20000 ||
        s.sync.some(
          (x, i) =>
            !Number.isFinite(x.beat) ||
            x.beat < 0 ||
            x.beat > 20032 ||
            !Number.isFinite(x.time) ||
            x.time < 0 ||
            x.time > 86400 ||
            (i > 0 && (x.beat <= s.sync![i - 1].beat || x.time <= s.sync![i - 1].time)),
        ))) ||
    s.tempo.length > 10000 ||
    s.tempo[0]?.at !== 0 ||
    s.tempo.some(
      (t, i) =>
        !(t.at >= 0 && t.at < 20000 && t.bpm >= 10 && t.bpm <= 600) || (i && t.at <= s.tempo[i - 1].at),
    )
  )
    throw bad()
  for (const p of s.parts) {
    if (
      !p.notes.length ||
      p.notes.length > 5000 ||
      typeof p.name !== 'string' ||
      !(p.gain >= 0 && p.gain <= 1) ||
      p.notes.some(
        (n, i) =>
          !(
            Number.isInteger(n.note) &&
            n.note >= 0 &&
            n.note <= 127 &&
            n.start >= 0 &&
            n.end > n.start &&
            n.end <= 20000
          ) ||
          (n.grace != null &&
            (!Array.isArray(n.grace) ||
              n.grace.length > 16 ||
              n.grace.some((v) => !Number.isInteger(v) || v < 0 || v > 127))) ||
          (n.text != null && typeof n.text !== 'string') ||
          (n.chord != null && typeof n.chord !== 'string') ||
          (i && n.start < p.notes[i - 1].end - 1e-6),
      )
    )
      throw bad()
  }
  return s
}
export function clock(tempo: Sheet['tempo']) {
  let total = 0
  const times = tempo.map(({ at }, i) => {
    if (i) total += ((at - tempo[i - 1].at) * 60) / tempo[i - 1].bpm
    return total
  })
  return (beat: number) => {
    let lo = 0,
      hi = tempo.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (tempo[mid].at <= beat) lo = mid
      else hi = mid
    }
    return times[lo] + ((beat - tempo[lo].at) * 60) / tempo[lo].bpm
  }
}
export function audioClock(s: Sheet) {
  const native = clock(s.tempo),
    points = s.sync
  if (!points?.length && !s.omitted?.length) return native
  // Remove the duration of skipped measures *before* interpolating. Simply
  // jumping to the following bar would squeeze the preceding one as well.
  const skipped = new Set(s.omitted)
  const edges = skipped.size ? barPositions(s) : []
  const removed = new Float64Array(edges.length)
  for (let i = 1; i < edges.length; i++)
    removed[i] = removed[i - 1] + (skipped.has(i - 1) ? native(edges[i]) - native(edges[i - 1]) : 0)
  const clockPosition = (beat: number) => {
    if (!edges.length) return native(beat)
    let lo = 0,
      hi = edges.length
    while (hi - lo > 1) {
      const j = (lo + hi) >> 1
      if (edges[j] <= beat) lo = j
      else hi = j
    }
    return native(skipped.has(lo) ? edges[lo] : beat) - removed[lo]
  }
  if (!points?.length) return clockPosition
  const xs = points.map((x) => clockPosition(x.beat))
  return (beat: number) => {
    let lo = 0,
      hi = points.length
    while (lo < hi) {
      const j = (lo + hi) >> 1
      if (points[j].beat <= beat) lo = j + 1
      else hi = j
    }
    const index = Math.max(0, lo - 1),
      a = points[index]
    const span = xs[lo] - xs[index]
    const factor = lo && lo < points.length && span > 1e-8 ? (points[lo].time - a.time) / span : 1
    return Math.max(0, a.time + (clockPosition(beat) - xs[index]) * factor)
  }
}
// Tempo changes may occur inside a held note. Keep all boundaries on the conductor's clock.
export function barPositions(s: Sheet) {
  const end = Math.max(...s.parts.map((p) => p.notes.at(-1)?.end ?? 0), s.barlines?.at(-1) ?? 0)
  const edges = [...(s.barlines ?? [0])]
  let at = edges.at(-1)!,
    i = 0,
    meter = s.meter
  const changes = s.changes ?? []
  while (at < end - 1e-7) {
    while (changes[i]?.at <= at + 1e-7) meter = changes[i++].meter
    at = Math.min(changes[i]?.at ?? Infinity, at + (4 * meter[0]) / meter[1])
    if (edges.length > 20000 || at <= edges.at(-1)! || !Number.isFinite(at)) throw bad()
    edges.push(at)
  }
  return edges
}
function notesOnClock(s: Sheet, i: number, sec: (beat: number) => number, tempo = 1, shift = 0) {
  return s.parts[i].notes.flatMap((n): Mark[] => {
    const start = sec(n.start) / tempo,
      end = sec(n.end) / tempo,
      grace = n.grace ?? []
    if (end - start < 1 / SR) return []
    const unit = Math.min(0.075 / tempo, ((end - start) * 0.35) / Math.max(1, grace.length))
    return [
      ...grace.map((note, j) => ({
        note: note + shift,
        start: start + j * unit,
        end: start + (j + 1) * unit,
      })),
      { ...n, note: n.note + shift, start: start + unit * grace.length, end },
    ]
  })
}
export function timed(s: Sheet, i = s.selected) {
  return notesOnClock(s, i, clock(s.tempo))
}
// The stored score is in native beats. Linked audio can skip bars and may
// be transposed or time-stretched independently of the score.
export function linkedNotes(s: Sheet, tempo = 1, shift = 0) {
  const sec = audioClock(s)
  return (i = s.selected) => notesOnClock(s, i, sec, tempo, shift)
}
function split(parts: Staff[], name: string, notes: Mark[]) {
  const lanes: Mark[][] = []
  for (const n of notes.sort((x, y) => x.start - y.start || y.note - x.note)) {
    if (n.end <= n.start) continue
    const lane = lanes.find((l) => l.at(-1)!.end <= n.start + 1e-6)
    if (lane) lane.push(n)
    else if (lanes.length < 64) lanes.push([n])
    else throw bad()
  }
  for (const [i, notes] of lanes.entries())
    parts.push({ name: name + (lanes.length > 1 ? ' ' + (i + 1) : ''), notes, gain: 0.55 })
}
export function midiSheet(bytes: Uint8Array, title: string): Sheet {
  let i = 0
  const read = (length: number) => {
    if (i + length > bytes.length) throw bad()
    let n = 0
    while (length--) n = n * 256 + bytes[i++]
    return n
  }
  const variable = () => {
    let v = 0
    for (let j = 0; j < 4; j++) {
      const b = read(1)
      v = 128 * v + (b & 127)
      if (b < 128) return v
    }
    throw bad()
  }
  if (read(4) !== 0x4d546864 || read(4) !== 6 || read(2) > 1) throw bad()
  const count = read(2),
    q = read(2)
  if (!count || count > 512 || q === 0 || q >= 32768) throw bad()
  const meters = new Map<number, Sheet['meter']>()
  const tempos = new Map([[0, 120]]),
    parts: Staff[] = []
  let meter: Sheet['meter'] = [4, 4],
    fifths = 0,
    minor = false
  for (let k = 0; k < count; k++) {
    if (read(4) !== 0x4d54726b) throw bad()
    const size = read(4),
      end = i + size
    if (end > bytes.length) throw bad()
    const opened = new Map<number, Mark[]>(),
      lanes = new Map<number, Mark[]>()
    let t = 0,
      last = 0,
      name = '',
      lyric = ''
    while (i < end) {
      t += variable()
      const beat = t / q
      let status = read(1)
      if (status < 128) {
        i--
        status = last
        if (!status) throw bad()
      }
      if (status === 255) {
        const type = read(1),
          length = variable()
        if (i + length > end) throw bad()
        if (type === 81 && length === 3) tempos.set(beat, 60e6 / read(3))
        else if (type === 89 && length === 2) {
          const key = read(1)
          fifths = key > 127 ? key - 256 : key
          minor = !!read(1)
          if (Math.abs(fifths) > 6) fifths = 0
        } else if (type === 88 && length === 4) {
          const change: Sheet['meter'] = [read(1), 2 ** read(1)]
          if (!beat) meter = change
          else meters.set(beat, change)
          i += 2
        } else {
          if (type === 3 || type === 5) {
            const text = new TextDecoder().decode(bytes.subarray(i, i + Math.min(length, 256)))
            if (type === 3) name = text
            else lyric = text
          }
          i += length
        }
      } else if (status === 240 || status === 247) {
        const len = variable()
        i += len
        last = 0
      } else if (status >= 240) throw bad()
      else {
        last = status
        const kind = status >> 4,
          ch = status & 15,
          note = read(1),
          key = ch * 128 + note,
          v = kind === 12 || kind === 13 ? 0 : read(1)
        if (ch === 9) continue
        if (kind === 9 && v) {
          const list = opened.get(key) ?? []
          list.push({ note, start: beat, end: beat, text: lyric, accent: v > 100 })
          opened.set(key, list)
          lyric = ''
        } else if (kind === 8 || kind === 9) {
          const n = opened.get(key)?.shift()
          if (n) {
            const notes = lanes.get(ch) ?? []
            notes.push({ ...n, end: beat })
            lanes.set(ch, notes)
          }
        }
      }
    }
    if (i !== end || [...opened.values()].some((a) => a.length)) throw bad()
    for (const [channel, notes] of lanes)
      split(
        parts,
        (name || ui('트랙') + ' ' + (k + 1)) + (lanes.size > 1 ? ' · ' + (channel + 1) : ''),
        notes,
      )
  }
  return checkScore({
    title,
    meter,
    changes: meters.size
      ? [...meters].map(([at, meter]) => ({ at, meter })).sort((a, b) => a.at - b.at)
      : undefined,
    fifths,
    minor,
    tempo: [...tempos].map(([at, bpm]) => ({ at, bpm })).sort((x, y) => x.at - y.at),
    parts,
    selected: 0,
  })
}
export function xmlSheet(xml: string, title: string, bpm: number): Sheet {
  if (/<!ENTITY/i.test(xml)) throw bad()
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'score-partwise') throw bad()
  const parts: Staff[] = [],
    tempos = new Map([[0, bpm]])
  const names = [...doc.querySelectorAll('score-part')].map((n) => n.querySelector('part-name')?.textContent)
  const key = Number(doc.querySelector('key fifths')?.textContent ?? 0)
  const fifths = Number.isInteger(key) && Math.abs(key) <= 6 ? key : 0,
    minor = doc.querySelector('key mode')?.textContent === 'minor'
  const meter: Sheet['meter'] = [
    Number(doc.querySelector('time beats')?.textContent ?? 4),
    Number(doc.querySelector('time beat-type')?.textContent ?? 4),
  ]
  const barlines = [0],
    changes: NonNullable<Sheet['changes']> = []
  for (const [pi, part] of [...doc.querySelectorAll('part')].entries()) {
    let div = 1,
      t = 0,
      previous = 0,
      transpose = 0,
      chord = ''
    const voices = new Map<string, Mark[]>(),
      ornaments = new Map<string, number[]>()
    for (const bar of part.querySelectorAll('measure')) {
      let max = t
      for (const e of bar.children) {
        const find = (s: string) => e.querySelector(s)?.textContent ?? ''
        if (e.tagName === 'attributes') {
          if (!pi && t > 0 && find('time beats'))
            changes.push({ at: t, meter: [Number(find('time beats')), Number(find('time beat-type'))] })
          if (find('divisions')) div = Number(find('divisions'))
          if (find('transpose chromatic'))
            transpose = Number(find('transpose chromatic')) + 12 * Number(find('transpose octave-change'))
          if (!(div > 0)) throw bad()
        }
        if (e.tagName === 'direction' || e.tagName === 'sound') {
          const tempo =
            e.getAttribute('tempo') ?? e.querySelector('sound')?.getAttribute('tempo') ?? find('per-minute')
          if (tempo) tempos.set(t + Number(find('offset')) / div, Number(tempo))
        }
        if (e.tagName === 'harmony')
          chord = find('root-step') + ({ major: '', minor: 'm', dominant: '7' }[find('kind')] ?? find('kind'))
        if (
          e.tagName === 'direction' &&
          !find('per-minute') &&
          /^[A-G][b#]?[a-z0-9]*(?:\/[A-G][b#]?)?$/.test(find('words'))
        )
          chord = find('words')
        if (!['backup', 'forward', 'note'].includes(e.tagName)) continue
        const span = Number(find('duration')) / div
        if (e.tagName === 'backup') {
          t -= span
          continue
        }
        const isChord = e.querySelector('chord')
        const start = isChord ? previous : t,
          end = start + span
        if (!isChord) {
          previous = t
          t = end
        }
        max = Math.max(max, end)
        if (!e.querySelector('pitch')) continue
        const key = (find('staff') || '1') + '-' + (find('voice') || '1')
        const notes = voices.get(key) ?? []
        const note =
          12 * (1 + Number(find('octave'))) +
          [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(find('step'))] +
          Number(find('alter')) +
          transpose
        if (e.querySelector('grace')) {
          const group = ornaments.get(key) ?? []
          ornaments.set(key, [...group, note])
          continue
        }
        const tie =
          e.querySelector('tie[type=stop]') &&
          notes.slice(-32).find((x) => x.note === note && Math.abs(x.end - start) < 1e-6)
        if (tie) tie.end = end
        else
          notes.push({
            start,
            end,
            note,
            text: [...e.querySelectorAll('lyric text')].map((x) => x.textContent).join(' / '),
            grace: ornaments.get(key),
            chord,
            accent: !!e.querySelector('accent'),
            hold: !!e.querySelector('fermata'),
          })
        ornaments.delete(key)
        chord = ''
        voices.set(key, notes)
      }
      t = max
      if (!pi && t > barlines.at(-1)!) barlines.push(t)
    }
    for (const [v, notes] of voices)
      split(parts, (names[pi] || ui('성부') + ' ' + (pi + 1)) + (voices.size > 1 ? ' · ' + v : ''), notes)
  }
  return checkScore({
    title,
    meter,
    barlines,
    changes: changes.length ? changes : undefined,
    fifths,
    minor,
    tempo: [...tempos].map(([at, bpm]) => ({ at, bpm })).sort((x, y) => x.at - y.at),
    parts,
    selected: 0,
  })
}

export function renderScore(sheet: Sheet, a4: number): Song {
  checkScore(sheet)
  const selected = sheet.parts[sheet.selected]
  const song = piano(
    timed(sheet).map((n) =>
      !n.text && (sheet.fifths ?? 0) < 0
        ? {
            ...n,
            text:
              ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'][n.note % 12] +
              (Math.floor(n.note / 12) - 1),
          }
        : n,
    ),
    sheet.title + ' · ' + selected.name,
    a4,
  )
  song.sheet = sheet
  const bed = sheet.parts.filter((p, i) => i !== sheet.selected && !p.mute && p.gain > 0)
  const seconds = clock(sheet.tempo)
  const end = seconds(Math.max(...sheet.parts.map((p) => p.notes.at(-1)!.end))) + 0.32
  if (end >= 900) throw Error('15분 미만의 악보를 선택하세요.')
  song.duration = end
  if (bed.length) {
    const samples = (song.backing = new Float32Array(Math.ceil(end * SR)))
    const scale =
      1 /
      Math.max(
        1,
        bed.reduce((sum, p) => sum + p.gain, 0),
      )
    for (const p of bed) {
      const track = piano(timed(sheet, sheet.parts.indexOf(p)), p.name, a4).guide!
      for (let i = 0; i < track.samples.length; i++) samples[i] += track.samples[i] * p.gain * scale
    }
    song.bedName = bed.map((p) => p.name).join(' · ')
  }
  if (song.guide!.samples.length < Math.ceil(end * SR)) {
    const padded = new Float32Array(Math.ceil(end * SR))
    padded.set(song.guide!.samples)
    song.guide!.samples = padded
  }
  return song
}

const ticks = (n: number) => Math.round(480 * n)
export function exportMidi(s: Sheet) {
  checkScore(s)
  const bytes: number[] = []
  const be = (v: number, n: number) => Array.from({ length: n }, (_, i) => (v >>> ((n - i - 1) * 8)) & 255)
  const vlq = (v: number) => {
    const a = [v & 127]
    while ((v >>= 7)) a.unshift(128 + (v & 127))
    return a
  }
  type E = [number, number[]]
  const track = (events: E[]) => {
    const output: number[] = []
    let t = 0
    for (const [at, data] of events.sort(([x], [y]) => x - y)) {
      output.push(...vlq(at - t), ...data)
      t = at
    }
    output.push(0, 255, 47, 0)
    bytes.push(77, 84, 114, 107, ...be(output.length, 4))
    for (const n of output) bytes.push(n)
  }
  const meta = (type: number, text: string) => {
    const data = new TextEncoder().encode(text.slice(0, 256))
    return [255, type, ...vlq(data.length), ...data]
  }
  bytes.push(77, 84, 104, 100, 0, 0, 0, 6, 0, 1, ...be(s.parts.length + 1, 2), 1, 224)
  track([
    [0, [255, 89, 2, (s.fifths ?? 0) & 255, s.minor ? 1 : 0]],
    [0, [255, 88, 4, s.meter[0], Math.log2(s.meter[1]), 24, 8]],
    ...(s.changes ?? []).map(({ at, meter }): E => [
      ticks(at),
      [255, 88, 4, meter[0], Math.log2(meter[1]), 24, 8],
    ]),
    ...s.tempo.map(({ at, bpm }): E => [ticks(at), [255, 81, 3, ...be(Math.round(60e6 / bpm), 3)]]),
  ])
  for (const [i, part] of s.parts.entries()) {
    const ch = (i % 15) + (i % 15 >= 9 ? 1 : 0)
    const events: E[] = [[0, meta(3, part.name)]]
    for (const n of part.notes) {
      if (n.text) events.push([ticks(n.start), meta(5, n.text)])
      events.push(
        [ticks(n.start), [144 + ch, n.note, n.accent ? 113 : 84]],
        [ticks(n.end), [128 + ch, n.note, 0]],
      )
    }
    track(events)
  }
  return new Uint8Array(bytes)
}
const escape = (v: string) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const abc = ['C', '^C', 'D', '^D', 'E', 'F', '^F', 'G', '^G', 'A', '^A', 'B']
function bars(s: Sheet, p: Staff) {
  const edges = barPositions(s).map(ticks)
  let index = 0
  if (edges.length > 2001 || edges.some((v, i) => i && v <= edges[i - 1])) throw bad()
  return edges.slice(1).map((finish, j) => {
    const begin = edges[j],
      rows: { i: number; span: number; prev?: boolean; next?: boolean }[] = []
    let pos = begin
    while (index < p.notes.length) {
      const n = p.notes[index],
        a = ticks(n.start),
        b = ticks(n.end)
      if (a >= finish) break
      if (a > pos) rows.push({ i: -1, span: a - pos })
      pos = Math.min(finish, b)
      if (b <= a) throw bad()
      rows.push({ i: index, span: pos - Math.max(begin, a), prev: a < begin, next: b > finish })
      if (b > finish) break
      index++
    }
    if (pos < finish) rows.push({ i: -1, span: finish - pos })
    return { rows, begin, finish }
  })
}
export function exportXml(s: Sheet) {
  checkScore(s)
  const list = s.parts
    .map((p, i) => '<score-part id="P' + i + '"><part-name>' + escape(p.name) + '</part-name></score-part>')
    .join('')
  const parts = s.parts
    .map((p, i) => {
      const measures = bars(s, p)
        .map(({ begin, finish, rows }, j) => {
          let body = j
            ? ''
            : '<attributes><divisions>480</divisions><key><fifths>' +
              (s.fifths ?? 0) +
              '</fifths><mode>' +
              (s.minor ? 'minor' : 'major') +
              '</mode></key><time><beats>' +
              s.meter[0] +
              '</beats><beat-type>' +
              s.meter[1] +
              '</beat-type></time></attributes>'
          const change = s.changes?.find((c) => ticks(c.at) === begin)
          if (j && change)
            body +=
              '<attributes><time><beats>' +
              change.meter[0] +
              '</beats><beat-type>' +
              change.meter[1] +
              '</beat-type></time></attributes>'
          if (!i)
            for (const t of s.tempo) {
              const offset = ticks(t.at) - begin
              if (offset >= 0 && ticks(t.at) < finish)
                body +=
                  '<direction><direction-type><words>♩ = ' +
                  t.bpm +
                  '</words></direction-type><offset>' +
                  offset +
                  '</offset><sound tempo="' +
                  t.bpm +
                  '"/></direction>'
            }
          for (const row of rows) {
            const n = p.notes[row.i],
              length = '<duration>' + row.span + '</duration>'
            if (!n) {
              body += '<note><rest/>' + length + '</note>'
              continue
            }
            if (!row.prev)
              for (const pitch of n.grace ?? []) {
                const label = abc[pitch % 12]
                body +=
                  '<note><grace/><pitch><step>' +
                  label.at(-1) +
                  '</step>' +
                  (label.length > 1 ? '<alter>1</alter>' : '') +
                  '<octave>' +
                  (Math.floor(pitch / 12) - 1) +
                  '</octave></pitch></note>'
              }
            const name = abc[n.note % 12]
            if (n.chord && !row.prev)
              body +=
                '<direction><direction-type><words>' +
                escape(n.chord) +
                '</words></direction-type></direction>'
            body +=
              '<note><pitch><step>' +
              name.at(-1) +
              '</step>' +
              (name.length > 1 ? '<alter>1</alter>' : '') +
              '<octave>' +
              (Math.floor(n.note / 12) - 1) +
              '</octave></pitch>' +
              length
            if (row.prev) body += '<tie type="stop"/>'
            if (row.next) body += '<tie type="start"/>'
            if (n.accent || n.hold || row.prev || row.next)
              body +=
                '<notations>' +
                (row.prev ? '<tied type="stop"/>' : '') +
                (row.next ? '<tied type="start"/>' : '') +
                (n.accent ? '<articulations><accent/></articulations>' : '') +
                (n.hold ? '<fermata/>' : '') +
                '</notations>'
            if (n.text && !row.prev) body += '<lyric><text>' + escape(n.text) + '</text></lyric>'
            body += '</note>'
          }
          return '<measure number="' + (j + 1) + '">' + body + '</measure>'
        })
        .join('')
      return '<part id="P' + i + '">' + measures + '</part>'
    })
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>' +
    escape(s.title) +
    '</work-title></work><part-list>' +
    list +
    '</part-list>' +
    parts +
    '</score-partwise>'
  )
}
export function notation(s: Sheet, highlight: number, window = 4) {
  const p = s.parts[s.selected]
  const positions = new Map<number, number>()
  let text =
    'X:1\nM:' +
    s.meter.join('/') +
    '\nL:1/4\nK:' +
    (s.minor ? minors : signatures)[6 + (s.fifths ?? 0)] +
    ' ' +
    (s.clef ?? (p.notes.reduce((sum, n) => sum + n.note, 0) / p.notes.length < 58 ? 'bass' : 'treble')) +
    '\n'
  const lines = bars(s, p)
  const focus = Math.max(
    0,
    lines.findIndex((l) => l.rows.some((r) => r.i === highlight)),
  )
  const first = window === 4 ? Math.max(0, focus - 1) : Math.floor(focus / window) * window
  const sig = s.fifths ?? 0
  const letters = 'CDEFGAB',
    changed = (sig < 0 ? 'BEADGC' : 'FCGDAE').slice(0, Math.abs(sig))
  const pcs = [0, 2, 4, 5, 7, 9, 11].map(
    (k, i) => (k + (changed.includes(letters[i]) ? Math.sign(sig) : 0) + 12) % 12,
  )
  for (const { rows } of lines.slice(first, first + window)) {
    const alters = new Set<string>()
    const spell = (midi: number) => {
      const degree = pcs.indexOf(midi % 12)
      const letter = degree < 0 ? abc[midi % 12].at(-1)! : letters[degree]
      const k = letter + Math.floor(midi / 12)
      if (degree < 0) {
        alters.add(k)
        return (abc[midi % 12].length === 1 ? '=' : '') + abc[midi % 12]
      }
      const prefix = alters.has(k) ? (changed.includes(letter) ? (sig < 0 ? '_' : '^') : '=') : ''
      alters.delete(k)
      return prefix + letter
    }
    for (const { i, span, prev, next } of rows) {
      const n = p.notes[i]
      positions.set(text.length, i)
      const octave = n ? Math.floor(n.note / 12) - 5 : 0
      const label =
        n && (n.chord || n.text)
          ? '"' +
            (n.chord || n.text || '').replace(/[^A-Za-z0-9가-힣ㄱ-ㅎㅏ-ㅣ♭♯# +.-]/g, '').slice(0, 15) +
            '"'
          : ''
      const ornament =
        n?.grace?.length && !prev
          ? '{' +
            n.grace
              .map((v) => spell(v) + (v >= 60 ? "'" : ',').repeat(Math.abs(Math.floor(v / 12) - 5)))
              .join('') +
            '}'
          : ''
      const glyph = n
        ? label +
          ornament +
          (n.hold ? '!fermata!' : '') +
          (n.accent ? '!accent!' : '') +
          spell(n.note) +
          (octave >= 0 ? "'" : ',').repeat(Math.abs(octave))
        : 'z'
      text += glyph + clamp(span, 1, 61440) + '/480' + (next ? '-' : '') + ' '
    }
    text += '| '
  }
  return { text, positions, first }
}
