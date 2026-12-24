// Run with node --experimental-strip-types tests/sustained-reference.ts
// VocalSet 1.2 CC-BY 4.0 attribution and file digests in public/vocalset/NOTICE.txt.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createNgan } from '@wrinh/ngan'
import { createPraatWasm } from 'praat-wasm'
import { SR } from '../src/audio/core.ts'
import { synth, source } from '../src/coach/acoustics.ts'
import { steadyWindow } from '../src/coach/tools/research.ts'
import { selectedFrames } from '../src/coach/analysis.ts'
import { analyzePcm } from '../src/coach/next/detection.ts'
import { compareReports, versions } from '../src/coach/next/comparison.ts'
import assert from 'node:assert/strict'
for (const [k, pkg] of [
  ['methodA', '@wrinh/ngan'],
  ['methodB', 'praat-wasm'],
] as const)
  assert.equal(versions[k], JSON.parse(readFileSync('node_modules/' + pkg + '/package.json', 'utf8')).version)
const e = await createNgan(),
  p = await createPraatWasm()
try {
  // Report every fixed centre clip first. A separate set uses the first 1 s
  // passing frame stability, before looking at either pulse report. Retain
  // both outcomes for every singer, including disagreements.
  const rows = readdirSync('public/vocalset')
    .filter((v) => v.includes('_long_straight_'))
    .sort()
  assert.equal(rows.length, 5)
  const controls = [0, 90].map((width) => {
    const x = synth({ ...source, pitch: 119, width, f1: 600, f2: 1150, tilt: 5 }).slice(0.2 * SR, 1.7 * SR)
    return {
      file: 'synth-' + width,
      start: 0.2,
      selection: 'control',
      ...compareReports(e, p, x, analyzePcm(x)),
    }
  })
  const real = rows.flatMap((file) => {
    const bytes = readFileSync('public/vocalset/' + file)
    const pos = bytes.indexOf('data', 36)
    assert.ok(
      pos !== -1 &&
        bytes.readUInt32LE(24) === SR &&
        bytes.readUInt16LE(22) === 1 &&
        bytes.readUInt16LE(34) === 16,
    )
    const voice = Float32Array.from(
      { length: bytes.readUInt32LE(pos + 4) / 2 },
      (_, j) => bytes.readInt16LE(pos + 8 + 2 * j) / 32768,
    )
    const center = Math.floor((voice.length - 1.5 * SR) / 2)
    assert.ok(center >= 0)
    const x = voice.slice(center, center + 1.5 * SR)
    const frames = analyzePcm(voice)
    const region = steadyWindow(frames, [0, voice.length / SR])
    assert.ok(region, file + ' has no frame candidate, report separately')
    const window = voice.slice(Math.round(region[0] * SR), Math.round(region[1] * SR))
    assert.equal(window.length, SR)
    return [
      { file, start: center / SR, selection: 'center', ...compareReports(e, p, x, analyzePcm(x)) },
      {
        file,
        start: region[0],
        selection: 'first',
        ...compareReports(e, p, window, selectedFrames(frames, region)),
      },
    ]
  })
  const results = [...controls, ...real]
  writeFileSync(process.argv[2] ?? '.dev/n144/sustained.json', JSON.stringify(results, null, 2) + '\n')
} finally {
  p.destroy()
}
