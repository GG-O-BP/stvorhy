import assert from 'node:assert/strict'
import test from 'node:test'
import { layouts, movieAspects, movieFormats, movieLayout, movieSize } from '../src/charts/layout.ts'
import { plotSize } from '../src/charts/pitch.ts'

test('encoder dimensions match the selected shape across all three views', () => {
  for (const layout of layouts) {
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
          const frame = movieLayout(layout, aspect, lyrics, guide)
          const { w, h, scale, band, charts, pitch, row, wave, spectrogram, bands } = frame
          assert.equal(w * scale, width)
          assert.equal(h * scale, height)
          assert.equal(band > 0, lyrics)
          assert.equal(charts + band, h)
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
