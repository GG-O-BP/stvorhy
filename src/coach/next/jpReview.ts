import { SR, type Cue, type Segment, type Song, type Track } from '../../audio/core.ts'
import type { Feedback } from './earReview.ts'
import { originals } from './originals.ts'
import { examples, phraseNotes, slotID, type Slot } from './mora.ts'
export { requestedPhrase } from './finder.ts'

export function japaneseCue(c: Cue) {
  if (c.lang) return c.lang === 'ja'
  return !!(
    c.kana ||
    c.mora?.length ||
    c.spoken ||
    /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(c.original || c.text)
  )
}

export function intersect(r: Segment, window: Segment): Segment | undefined {
  const a = Math.max(r[0], window[0]),
    b = Math.min(r[1], window[1])
  if (a < b) return [a, b]
}
export function recordedPart(r: Segment, t?: Track) {
  if (t) return intersect(r, [t.start, t.start + t.samples.length / SR])
}

// Match to the score, never the late or early delivery. One sustained
// target can span several morae. Don't pinpoint a draft boundary or a rest.
export function moraReview(slots: Slot[], notes: Feedback[]) {
  // A note may have pitch evidence while its attack is still unknown.
  // Never let a rhythm-only task with no measured onsets count as a pass.
  const observable = (n: Feedback) => !n.missing && (!n.unchecked || n.delta != null || n.entry != null)
  const partial = notes.filter((n) => observable(n) && n.unchecked).length
  const held = notes.filter((n) => !observable(n)).length
  const complete = notes.length - partial - held
  const pitch = notes.filter((n) => !n.missing && n.delta != null).length
  const rhythm = notes.filter((n) => !n.missing && n.entry != null).length
  const faults = notes.filter((n) => n.fault && observable(n))
  const hits = new Map<string, Feedback[]>()
  const holds = new Map<string, Feedback[]>()
  // Keep unverified targets apart from audible errors. An uncalibrated
  // clock or a note without a target gives no basis for a mora marker.
  for (const n of notes) {
    if (!(n.fault && observable(n)) && !(n.missing && n.target)) continue
    const [a, b] = n.target ?? n.range
    const matches = slots
      .map((q) => {
        const [l, h] = q.range
        const overlap = Math.min(b, h) - Math.max(a, l)
        return { q, overlap }
      })
      .filter(({ q, overlap }) => q.origin !== 'draft' && q.m.kind !== 'stop' && overlap > 0)
    if (!matches.length) continue
    const best = matches.reduce((x, y) => (x.overlap >= y.overlap ? x : y))
    // Do not claim a boundary when no single mora contains most of this target.
    if (best.overlap <= 0.5 * (b - a) + 1e-6) continue
    const key = slotID(best.q)
    const group = n.missing ? holds : hits
    group.set(key, [...(group.get(key) ?? []), n])
  }
  return { faults, held, hits, holds, partial, complete, pitch, rhythm }
}

// Only rebuild a practice pattern that can be reproduced exactly. Do not
// carry a position to a catalog copy of an edited or retuned performance.
export type SlowPreview = { index: number; root: number; bpm: number; from: number; slot: string }
export function slowerPhrase(
  song: Song,
  a4: number,
  key: number,
  tempo: number,
  slot: Slot,
): SlowPreview | undefined {
  if (song.kind !== '건반 음형' || key !== 0 || tempo !== 1 || slot.origin !== 'plan') return
  if (slot.m.kind === 'stop') return
  const id = /^mora-(\d+)-(\d+)-([\d.]+)-(\d+)$/.exec(song.uid || '')
  if (!id || Number(id[3]) !== a4) return
  const index = originals.findIndex((x) => x[2] === Number(id[1]))
  const root = Number(id[2]),
    from = Number(id[4])
  if (index < 0 || from <= 120 || from > 230 || root < 36 || root > 80) return
  const example = examples[index]
  const cues = song.lyrics?.cues
  if (!cues || cues[slot.index] !== slot.cue || cues.length !== example.words.length) return
  const original = phraseNotes(example, root, from).cues
  if (
    cues.some((cue, i) => {
      const expected = original[i]
      return Object.keys({ ...expected, ...cue }).some((k) => {
        const field = k as keyof Cue
        return JSON.stringify(cue[field]) !== JSON.stringify(expected[field])
      })
    })
  )
    return
  return { index, root, bpm: Math.min(120, Math.round(from * 0.8)), from, slot: slotID(slot) }
}
// Playback can include adjoining sounds for a closure. The selected interval
// stays separate so replay never enlarges a question, mark or export.
export function moraPlayback(slots: Slot[], active: Slot, r: Segment, voice?: Track) {
  const selected = intersect(active.range, r)
  if (!selected || !slots.includes(active)) return
  const closure = active.m.kind === 'stop'
  const listen = closure ? contextWindow(slots, active, r, 0) : selected
  const wider = listen[0] < selected[0] || listen[1] > selected[1]
  const clip = recordedPart(selected, voice)
  // A planned っ is a rest. Do not offer a silent piano button if the
  // selection contains the rest alone, or there is no adjacent tone.
  const restOnly =
    closure &&
    active.origin === 'plan' &&
    !slots.some((q) => q.m.kind !== 'stop' && intersect(q.range, listen))
  return {
    selected,
    wider,
    guide: restOnly ? undefined : listen,
    clip,
    replay: clip && recordedPart(listen, voice),
  }
}
export function contextWindow(slots: Slot[], active: Slot, r: Segment, seconds = 1.5): Segment {
  let i = slots.indexOf(active),
    j = i
  if (i < 0) return r
  // Keep one mora on either side to hear closures and vowel transitions.
  do {
    i = Math.max(0, i - 1)
    j = Math.min(slots.length - 1, j + 1)
  } while ((i > 0 || j + 1 < slots.length) && slots[j].range[1] - slots[i].range[0] < seconds)
  return intersect([slots[i].range[0], slots[j].range[1]], r) ?? r
}
