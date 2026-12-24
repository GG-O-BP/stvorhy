// Offline-only evaluation. Run on the local ENUNU cache created by
// singing-inputs.py. No decoded labels, recordings or singer IDs are emitted.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { SR, type Cue } from '../src/audio/core.ts'
import { hangulMora, type Sound } from '../src/audio/japanese.ts'
import { alignCues, dictionSequence, type Diction } from '../src/audio/articulation.ts'

const root = process.argv[2],
  split = process.argv[3] ?? 'validation'
if (!root || !['dev', 'validation', 'remaining'].includes(split))
  throw Error('Supply a cache directory and dev, validation or remaining')
const rows: { key: string; split: string; labels: Sound[] }[] = JSON.parse(
  readFileSync(join(root, 'index.json'), 'utf8'),
)
const cases = rows.filter((r) => r.split === split)
assert.equal(cases.length, split === 'remaining' ? 65 : 22)
const vocab = readFileSync('public/models/zipa.txt', 'utf8')
  .trim()
  .split(/\r?\n/)
  .map((l) => l.split(' ')[0])
assert.equal(vocab.length, 127)
function floats(path: string) {
  const data = readFileSync(path)
  return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
}
function references(labels: Sound[]) {
  const cases: { cue: Cue; truth?: number }[] = []
  let head: Sound | undefined
  let unsupported = 0
  for (const p of labels) {
    if (['pau', 'sil', 'GlottalStop', 'Edge'].includes(p.text)) head = undefined
    else if (p.text === 'cl' || p.text === 'N') {
      const prev = cases.at(-1)?.cue
      if (prev?.mora?.length === 1 && p.t > prev.t && p.t - prev.t < 0.85)
        prev.mora.push({ roman: p.text, offset: p.t - prev.t })
      head = undefined
    } else if (/^[aiueoIU]$/.test(p.text)) {
      const roman = (head?.text ?? '') + p.text.toLowerCase(),
        text = hangulMora(roman)
      // Supply the syllable identity and consonant onset. Never supply its
      // annotated vowel time to the matcher. Bare vowels are context only.
      if (text)
        cases.push({
          cue: { t: head?.t ?? p.t, lang: 'ja', mora: [{ roman, offset: 0 }], text },
          truth: head ? p.t : undefined,
        })
      else if (head) unsupported++
      head = undefined
    } else head = p
  }
  return { cases, unsupported }
}
function bench(shift: number) {
  let total = 0,
    unsupported = 0
  const errors: number[] = [],
    baseline: number[] = []
  for (const row of cases) {
    const file = join(root, row.key)
    const data = floats(file + '.raw')
    const expected = references(row.labels)
    unsupported += expected.unsupported
    const cues = expected.cases.map(({ cue }) => ({ ...cue, t: Math.max(0, cue.t + shift) }))
    const plan = dictionSequence(cues, 24)
    const results: (Diction | null)[] = []
    for (const start of [0, 12]) {
      const audio = new Float32Array(SR * 14)
      audio.set(data.subarray(Math.max(0, (start - 1) * SR), (start + 13) * SR), start === 0 ? SR : 0)
      const z = floats(file + '-' + start + '.z')
      assert.equal(z.length % vocab.length, 0)
      for (const [i, value] of alignCues(plan.rows, vocab, z, audio, start, start + 12, 0)) results[i] = value
    }
    const aligned = plan.collect(results)
    expected.cases.forEach(({ truth }, i) => {
      if (truth == null) return
      total++
      const d = aligned[i],
        val = d?.parts ? d.parts[0] : d
      if (val?.vowel == null || val.evidence < 0.15) return
      errors.push((val.vowel - truth) * 1000)
      baseline.push((cues[i].t - truth) * 1000)
    })
  }
  function stats(err: number[]) {
    const sorted = err.map(Math.abs).sort((a, b) => a - b)
    const q = (p: number) => Math.round(sorted[Math.floor(p * (sorted.length - 1))] * 10) / 10
    return {
      medianAbsMs: q(0.5),
      p90AbsMs: q(0.9),
      within50: sorted.filter((t) => t <= 50 + 1e-6).length,
      within100: sorted.filter((t) => t <= 100 + 1e-6).length,
    }
  }
  assert.ok(errors.length > 0 && errors.length <= total)
  return {
    shiftMs: Math.round(shift * 1000),
    total,
    unsupported,
    detected: errors.length,
    missing: total - errors.length,
    aligned: stats(errors),
    givenOnsetsForDetected: stats(baseline),
  }
}
console.log(
  JSON.stringify(
    { split, recordings: cases.length, evidence: 0.15, conditions: [0, -0.06, 0.06].map(bench) },
    null,
    2,
  ),
)
