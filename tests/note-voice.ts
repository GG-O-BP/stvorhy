// Coarse regression only. Count note starts within one 144 ms annotation
// bin and pitch classes within one semitone. One reference per detection.
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { frame, PitchState } from '../src/audio/dsp.ts'
import { SR, step } from '../src/audio/core.ts'
import { passages } from '../src/coach/performance.ts'
import { guideNotes } from '../src/phrase.ts'
import { scaleMarkers, landmarks } from './vocal-landmarks.ts'

function analyzeFile(file: string) {
  const wave = readFileSync('public/vocalset/' + file),
    h = wave.indexOf('data', 36)
  assert.ok(h > 0 && wave.readUInt32LE(24) === SR)
  const samples = Float32Array.from(
    { length: wave.readUInt32LE(h + 4) / 2 },
    (_, i) => wave.readInt16LE(h + 8 + 2 * i) / 32768,
  )
  const state = new PitchState()
  return Array.from({ length: Math.floor(samples.length / SR / step) }, (_, i) =>
    frame(samples, SR, Math.round(i * step * SR), i * step, -60, state),
  )
}

let targets = 0
const totals = [
  [0, 0],
  [0, 0],
]
for (const file of readdirSync('public/vocalset')
  .filter((x) => /_(arpeggios|scales)_/.test(x))
  .sort()) {
  const [who, mode, kind] = file.split('_')
  const scales = mode === 'scales'
  const notes = scales ? [0, 2, 4, 5, 7, 9, 11, 12, 14, 12, 11, 9, 7, 5, 4, 2, 0] : [0, 4, 7, 12, 7, 4, 0]
  const ts = (scales ? scaleMarkers : landmarks)[who + '_' + kind].map((i) => i * 9 * step)
  assert.equal(notes.length, ts.length)
  const f = analyzeFile(file)
  const analysis = passages(f, [0, Infinity]).map((n) => ({ t: n.start, n: n.pitch }))
  const menu = guideNotes(f, 440).map((n) => ({ t: n.t, n: n.note }))
  targets += ts.length
  const row = [analysis, menu].map((items, channel) => {
    let prior = -1,
      hits = 0
    for (const [i, t] of ts.entries()) {
      const k = items.findIndex(({ t: at, n }, j) => {
        const d = notes[i] + (scales && who === 'f2' ? 1 : 0) - n
        return (
          j > prior && Math.abs(t - at) <= step * 9 + 0.00001 && Math.abs(d - Math.round(d / 12) * 12) <= 1
        )
      })
      if (k >= 0) {
        prior = k
        hits++
      }
    }
    totals[channel][0] += hits
    totals[channel][1] += items.length
    return hits + '/' + items.length
  })
  console.log(who, mode, kind, ts.length, ...row)
}
for (const [i, [hits, found]] of totals.entries())
  console.log(i ? 'menu' : 'analysis', {
    hits,
    found,
    targets,
    f1: Math.round((20000 * hits) / (targets + found)) / 100,
  })
assert.equal(targets, 192)
for (const [channel, [hits, found]] of totals.entries()) {
  assert.ok(
    hits >= (channel ? 176 : 173) && (2 * hits) / (targets + found) >= 0.85,
    'Review VocalSet ' + (channel ? 'menu' : 'analysis') + ' note alignment',
  )
}

// The sustained vowels have no onset labels. Report splits separately
// from F1 and check that reducing the menu still leaves long regions.
const longFiles = readdirSync('public/vocalset')
  .filter((file) => file.includes('_long_'))
  .sort()
assert.equal(longFiles.length, 10)
const held = { analysis: 0, menu: 0, sustainedAnalysis: 0, sustainedMenu: 0 }
for (const file of longFiles) {
  const frames = analyzeFile(file)
  const analysis = passages(frames, [0, Infinity])
  const menu = guideNotes(frames, 440)
  const longAnalysis = analysis.filter((n) => n.end - n.start >= 1)
  const longMenu = menu.filter((n) => n.end - n.t >= 1)
  assert.ok(longAnalysis.length >= 3 && longMenu.length >= 3, 'Lost sustained regions in ' + file)
  held.analysis += analysis.length
  held.menu += menu.length
  held.sustainedAnalysis += longAnalysis.length
  held.sustainedMenu += longMenu.length
  console.log(file, analysis.length, menu.length, longAnalysis.length, longMenu.length)
}
console.log('sustained vowels', held)
