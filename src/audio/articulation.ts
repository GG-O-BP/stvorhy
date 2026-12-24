import { SR, clamp, type Cue } from './core.ts'

import { reading } from './kana.ts'
import { expected } from './japanese.ts'

// Pronunciation cues, not written lyrics, provide the sequence. Closely
// related phones share one CTC state. Blank spans never count as a vowel.
const initial = [
  'kɡg',
  'kɡg',
  'nɲ',
  'dt',
  'dt',
  'ɾlr',
  'm',
  'pb',
  'pb',
  'sʃɕ',
  'sʃɕ',
  '',
  'zʒʑɟd',
  'zʒʑɟt',
  'cʃɕt',
  'kɡ',
  't',
  'p',
  'hɦ',
]
const middle = [
  'aɑɐ',
  'eæɛ',
  'aɑɐ',
  'eæɛ',
  'ʌəɜɤɔ',
  'eɛæ',
  'ʌəɜɤɔ',
  'eɛæ',
  'oɔɒ',
  'aɑɐ',
  'eæɛ',
  'eøɛ',
  'oɔɒ',
  'uʊʉ',
  'ʌəɜɤɔ',
  'eɛ',
  'iɪy',
  'uʊʉ',
  'ɯɨɘ',
  'iɪɯ',
  'iɪ',
]
const final = [
  '',
  'kɡ',
  'kɡ',
  'kɡs',
  'n',
  'n',
  'n',
  'dt',
  'ɾlr',
  'ɾlk',
  'ɾlm',
  'ɾlp',
  'ɾls',
  'ɾlt',
  'ɾlp',
  'ɾlh',
  'm',
  'pb',
  'pb',
  'ts',
  'ts',
  'ŋ',
  'tz',
  'tʃ',
  'k',
  't',
  'p',
  'h',
]
type Field = 'consonant' | 'vowel' | 'coda'
type Label = { i: number; kind: Field; letters: string; start: number; end: number; t: number }
// Keep the written guide and optional Hangul hint out of the target sounds.
// A row is a nucleus with at most one following closure/nasal. Longer words
// need the measured or authored times expanded by dictionSequence first.
function phonesForCue(cue: Cue) {
  const r = reading(cue)
  if (r.ready && (!cue.lang || cue.lang === 'ja')) {
    const [unit, tail] = r.m
    if (
      !unit.vowel ||
      unit.kind === 'long' ||
      r.m.length > 2 ||
      (tail && tail.kind !== 'nasal' && tail.kind !== 'stop')
    )
      return
    const nucleus = expected(unit.vowel)[0]
    if (!nucleus) return
    const stem = unit.roman.replace(/^([kg])w/, '$1')
    const onset = stem === unit.vowel ? '' : expected(stem)[0]
    const coda = tail?.kind === 'nasal' ? 'nŋmɴɲ' : tail?.kind === 'stop' ? 'kɡgdtpsʃɕb' : ''
    return { onset, nucleus, coda, offset: tail?.offset }
  }
  // Older imports may have only a single phonetic Hangul character.
  if (cue.kana || cue.spoken || (cue.lang === 'ja' && cue.original)) return
  const syllable = cue.text.normalize('NFC').trim()
  if (syllable.length !== 1) return
  const code = syllable.charCodeAt(0) - 0xac00
  if (!(code >= 0 && code < 11172)) return
  return {
    onset: initial[Math.floor(code / 588)],
    nucleus: middle[Math.floor(code / 28) % 21],
    coda: final[code % 28],
    offset: undefined,
  }
}

export function targets(cues: Cue[], from: number, to: number) {
  const out: Label[] = []
  cues.forEach((cue, i) => {
    if (cue.t < from || cue.t >= to) return
    const sounds = phonesForCue(cue)
    if (!sounds) return
    const { onset, nucleus, coda, offset } = sounds
    const t = cue.t,
      end = Math.min(to, cues[i + 1]?.t ?? to),
      margin = clamp((end - t) * 0.36, 0.06, 0.24)
    if (onset)
      out.push({ i, kind: 'consonant', letters: onset, t, start: t - margin, end: Math.min(t + 0.32, end) })
    out.push({
      i,
      kind: 'vowel',
      letters: nucleus,
      t: t + (onset ? 0.075 : 0),
      start: t - margin,
      end: Math.min(t + 0.52, end + 0.09),
    })
    if (coda)
      out.push({
        i,
        kind: 'coda',
        letters: coda,
        t: offset != null ? t + offset : end - 0.08,
        start: t + 0.04,
        end: end + 0.12,
      })
  })
  return out
}

type Point = { frame: number; phone: string; prob: number }
// Ordered maximum likelihood path with a deletion state. Skipping a phone is
// cheaper than inserting it into silence. Only positive acoustic evidence
// contributes to the displayed boundaries. Blank samples stay on the axis.
export function alignPhones(labels: Label[], phones: string[], scores: Float32Array, start: number) {
  const count = Math.floor(scores.length / phones.length)
  const width = labels.length + 1
  const links = new Uint8Array(count * width)
  let prev = new Float64Array(width)
  const slots = labels.map((v) => phones.flatMap((p, i) => (i > 3 && v.letters.includes(p) ? [i] : [])))
  const best = (f: number, j: number) => {
    const off = f * phones.length
    let id = 0
    for (const n of slots[j]) if (!id || scores[off + n] > scores[off + id]) id = n
    return { frame: f, phone: phones[id], prob: id ? Math.exp(scores[off + id]) : 0 }
  }
  const skip = (i: number) => (labels[i].kind === 'vowel' ? 1.6 : 0.8)
  for (let j = 1; j < width; j++) prev[j] = prev[j - 1] - skip(j - 1)
  for (let f = 0; f < count; f++) {
    const row = new Float64Array(width)
    const t = start + 0.02 * f
    for (let j = 1; j < width; j++) {
      const v = labels[j - 1],
        drop = row[j - 1] - skip(j - 1)
      const index = f * width + j
      row[j] = prev[j]
      if (drop > row[j]) {
        row[j] = drop
        links[index] = 1
      }
      if (t < v.start || t > v.end) continue
      const p = best(f, j - 1)
      if (p.prob < 0.035) continue
      const prior = Math.min(2, Math.abs(v.t - t) * (v.kind === 'coda' ? 0.8 : 3))
      const value = prev[j - 1] + Math.log(p.prob / 0.13) - prior
      if (value > row[j]) {
        row[j] = value
        links[index] = 2
      }
    }
    prev = row
  }
  const matches = new Map<Label, Point>()
  for (let f = count - 1, j = labels.length; f >= 0 && j;) {
    const op = links[f * width + j]
    if (op === 2) matches.set(labels[j - 1], best(f, j - 1))
    if (op) j--
    if (op !== 1) f--
  }
  return matches
}

export type Diction = Boundary & { parts?: (Boundary | null)[] }
export function detectedVowels(rows: (Diction | null)[]) {
  return rows.reduce((count, d) => count + (d?.parts ?? [d]).filter((v) => v?.vowel != null).length, 0)
}
export type Boundary = { consonant?: number; vowel?: number; coda?: number; phones: string; evidence: number }
export function refineBoundary(samples: Float32Array, t: number, kind: Field) {
  // Search for local change on a 5 ms grid, not a fabricated interval
  // obtained by dividing a syllable evenly. Compare energy and spectral tilt.
  const energy = (center: number) => {
    let x = 0,
      y = 0
    const p = Math.round(center * SR)
    for (let i = p - 330; i < p + 330; i++) {
      const a = samples[i] ?? 0,
        b = samples[i - 1] ?? 0
      x += a * a
      y += (a - b) ** 2
    }
    return [Math.log(x + 1e-8), Math.log((y + 1e-7) / (x + 1e-7))]
  }
  let best = 0.32,
    position = t
  for (let i = -16; i <= 6; i++) {
    const at = t + i * 0.005
    const [before, h0] = energy(at - 0.012),
      [after, h1] = energy(at + 0.012)
    const change =
      (kind === 'coda' ? before - after : after - before) + (kind === 'vowel' ? h0 - h1 : h1 - h0) * 0.7
    const merit = change - 0.12 * Math.abs(i + 3)
    if (merit > best && after > -12) {
      best = merit
      position = at
    }
  }
  return position
}
export function alignCues(
  cues: Cue[],
  phones: string[],
  scores: Float32Array,
  samples: Float32Array,
  start: number,
  end: number,
  offset: number,
) {
  const labels = targets(cues, start + offset, end + offset)
  const base = start + offset - 1
  const matches = alignPhones(labels, phones, scores, base)
  const result = new Map<number, Diction>()
  for (const v of labels) {
    const p = matches.get(v)
    if (!p || p.prob < 0.075) continue
    const at = p.frame * 0.02
    const low = Math.round((at - 0.06) * SR)
    if (
      !samples
        .subarray(Math.max(0, low), Math.max(0, low + Math.round(0.115 * SR)))
        .some((n) => Math.abs(n) > 0.001)
    )
      continue
    const d: Diction = result.get(v.i) ?? { phones: '', evidence: 1 }
    const previous = d.vowel ?? d.consonant ?? -1
    const t = clamp(base + refineBoundary(samples, at, v.kind), Math.max(offset, v.start), v.end)
    if (t <= previous) continue
    d[v.kind] = t
    d.phones += p.phone
    d.evidence = Math.min(d.evidence, p.prob)
    result.set(v.i, d)
  }
  return [...result].filter(([, v]) => v.vowel != null)
}

// Group a closure or nasal with the preceding nucleus for the acoustic
// matcher. Its own mora index and source timestamp remain in the lyric.
export function dictionSequence(cues: Cue[], duration: number) {
  const expanded: { cue: Cue; index: number; part: number; units: number }[] = []
  cues.forEach((cue, index) => {
    const r = reading(cue),
      end = cues[index + 1]?.t ?? duration
    const offsets =
      cue.marks ?? (r.m.every((v) => v.offset != null) ? r.m.map((v) => cue.t + v.offset!) : undefined)
    if (
      !r.ready ||
      (cue.lang && cue.lang !== 'ja') ||
      !offsets ||
      r.m.length !== offsets.length ||
      !offsets.every((t, i) => t >= cue.t && t < end && (!i || t > offsets[i - 1]))
    ) {
      expanded.push({ cue, index, part: 0, units: 1 })
      return
    }
    for (const [part, m] of r.m.entries()) {
      if (m.kind === 'long') continue
      if (m.kind === 'stop' || m.kind === 'nasal') {
        const prev = expanded.at(-1)
        if (prev && prev.index === index && prev.cue.mora?.length === 1) {
          prev.cue.mora.push({ roman: m.roman, offset: offsets[part] - prev.cue.t })
          prev.cue.text += m.kana
        }
        continue
      }
      expanded.push({
        cue: { t: offsets[part], text: m.kana, mora: [{ roman: m.roman, offset: 0 }] },
        index,
        part,
        units: r.m.length,
      })
    }
  })
  return {
    rows: expanded.map((x) => x.cue),
    collect(aligned: (Diction | null)[]) {
      const out: (Diction | null)[] = cues.map(() => null)
      expanded.forEach(({ index, part, units }, j) => {
        const d = aligned[j]
        if (!d) return
        if (units === 1) {
          out[index] = d
          return
        }
        // Never move the next detected vowel into an undetected first slot.
        const state = out[index] ?? { phones: '', evidence: 0, parts: Array(units).fill(null) }
        if (part === 0) Object.assign(state, d)
        state.parts![part] = { ...d }
        out[index] = state
      })
      return out
    },
  }
}
