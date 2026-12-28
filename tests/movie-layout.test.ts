import assert from 'node:assert/strict'
import test from 'node:test'
import { movieAspects, movieFormats, movieLayout, movieOptions, movieSize } from '../src/charts/layout.ts'
import { tableRate, tableWindow } from '../src/charts/movieTable.ts'
import { fps } from '../src/charts/movie.ts'
import { analysisPart, acousticRows, type Acoustics } from '../src/audio/acoustics.ts'
import { type Frame, SR } from '../src/audio/core.ts'
import { plotSize } from '../src/charts/pitch.ts'

test('all five movie options keep the table, charts and captions in separate regions', () => {
  for (const { layout, table } of Object.values(movieOptions)) {
    assert.deepEqual(movieSize(layout, 'standard'), {
      width: 960,
      height: layout === 'combined' ? 1080 : 540,
    })
    for (const aspect of movieAspects) {
      const { width, height } = movieSize(layout, aspect)
      const ratio = movieFormats[aspect].ratio
      if (ratio) {
        const [x, y] = ratio.split(':').map(Number)
        assert.equal(width * y, height * x)
        assert.equal(Math.min(width, height), 1080)
      }
      for (const guide of [true, false]) {
        for (const lyrics of [true, false]) {
          const frame = movieLayout(layout, aspect, lyrics, guide, table)
          const { w, h, scale, band, charts, chartWidth, metrics, pitch, row, wave, spectrogram, bands } =
            frame
          assert.equal(w * scale, width)
          assert.equal(h * scale, height)
          assert.equal(band > 0, lyrics)
          assert.equal(!!metrics, table)
          assert.equal(charts + band + (metrics && !metrics.side ? metrics.height : 0), h)
          assert.equal(chartWidth + (metrics?.side ? metrics.width : 0), w)
          if (metrics) {
            assert.equal(metrics.x + metrics.width, w)
            assert.equal(metrics.y + metrics.height, h - band)
            assert.equal(metrics.side, width > height)
            assert.ok(metrics.width >= 200 && metrics.height >= 170)
          }
          assert.equal(pitch > 0, layout !== 'spectrum')
          if (pitch) {
            const p = plotSize(pitch, layout === 'pitch', false, guide, bands)
            assert.ok(p.cut - p.pitchTop > pitch / 2)
            assert.ok(p.bottom - p.levelTop >= 28)
            assert.equal(p.cut < p.levelTop, guide)
          }
          if (layout === 'pitch') assert.equal(pitch, charts)
          else {
            assert.equal(row, wave + spectrogram)
            assert.ok(wave >= 28 && spectrogram >= 70)
            assert.equal(pitch + row * (guide ? 2 : 1) + 20, charts)
          }
        }
      }
    }
  }
})

test('table windows advance on the take clock, including a partial final encoder block', () => {
  const readings = Array.from({ length: 17 }, (_, i) => ({ voice: [String(i)] }))
  const table = { title: '음향 분석', first: 0, labels: ['F0'], readings }
  const end = 2 * fps + 1
  for (let first = 0; first < end; first += fps / 2) {
    const stop = Math.min(end, first + fps / 2)
    const batch = tableWindow(table, first / fps, stop / fps)
    assert.ok(batch.readings.length <= tableRate / 2)
    for (let frame = first; frame < stop; frame++) {
      const index = Math.floor((frame * tableRate) / fps)
      assert.equal(batch.readings[index - batch.first], readings[index])
    }
  }
})

test('lab and movie use track offsets, the gate, missing pitch and the chosen reference F0', () => {
  const samples = new Float32Array(SR)
  samples[SR / 2] = 0.25
  const track = { start: 1.25, samples, frames: [{ t: 1.75, level: -20, hz: 440 } as Frame] }
  const cfg = { n: 4096, f0: 0 }
  const transfer: ArrayBuffer[] = []
  assert.equal(analysisPart(undefined, 1.75, -50, cfg, transfer), null)
  assert.equal(analysisPart(track, 1.75, -20, cfg, transfer), null)
  assert.equal(analysisPart(track, 2, -50, cfg, transfer), null)
  const point = analysisPart(track, 1.751, -50, cfg, transfer)!
  assert.equal(point.hz, 440)
  assert.equal(point.wave[point.wave.length / 2], 0.25)
  assert.deepEqual(transfer, [point.wave.buffer])
  assert.notEqual(point.wave.buffer, samples.buffer)
  assert.equal(analysisPart(track, 1.75, -50, { ...cfg, f0: 330 }, [])?.hz, 330)
  const missing: Acoustics = {
    engine: 'Ngan',
    bins: new Float32Array(),
    f0: 0,
    harmonics: [],
    formants: [],
    subs: [],
    hnr: null,
    cpp: NaN,
    cpps: NaN,
    tilt: NaN,
  }
  assert.deepEqual(
    acousticRows.map(([, value]) => value(missing)),
    Array(14).fill('—'),
  )
})
