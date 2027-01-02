import { ui } from '../i18n/index.ts'
import { at, SR, type Frame, type Song, type Track } from '../audio/core.ts'
import { dynamicsWindow } from '../audio/dynamics.ts'
import type { Studio } from '../studio.ts'
import { dataIn, drawPitch, frameBounds, guideColor, voiceColor, type PitchView } from './pitch.ts'
import { fixedRange, LivePitchRange, songRange } from './pitchRange.ts'
import { drawSpectro, spectrumSettings, type SpectralCache } from './spectral.ts'

import { movieFormats, movieLayout, movieSize, type MovieAspect, type Layout } from './layout.ts'
import { drawCaption } from './cues.ts'
import { drawMovieTable, tableWindow, type MovieTable } from './movieTable.ts'
import { drawWaveform, waveReader, type WaveReader } from './waveform.ts'
export const fps = 24

export function movieSettings(s: Studio, aspect: MovieAspect = 'standard') {
  const a4 = s.conditions?.a4 ?? s.prefs.a4
  const pitchWindow = fixedRange(s, a4)
  // A worker only receives a sliding slice of the score. Send the ruler
  // once, before that slice loses the highest and lowest guide notes.
  const guideRange = !pitchWindow && songRange(a4, s.song.guide?.frames, s.song.duet?.frames)
  return {
    aspect,
    start: s.song.student!.start,
    span: Math.max(2, Math.min(movieFormats[aspect].seconds, s.zoom)),
    spectrum: spectrumSettings(),
    demo: s.demo,
    guideLabel: ui('가이드'),
    voiceLabel: ui(s.demo ? '예시' : '보컬'),
    a4,
    naming: s.coach.naming,
    pitchWindow,
    ...(guideRange && { guideRange }),
    ...(s.pitchInk ? { texture: s.pitchInk } : {}),
    decibels: s.waveDecibels,
  }
}
type Settings = ReturnType<typeof movieSettings>
export type Sources = Pick<Song, 'guide' | 'duet' | 'lyrics'> & { student: Track; table?: MovieTable }
export type Block = {
  settings: Settings
  sources: ReturnType<typeof windowSources>
  layouts: Layout[]
  first: number
  end: number
  duration: number
  recording: boolean
}
export type Packet = { data: Uint8Array; type: EncodedVideoChunkType; timestamp: number; duration: number }

// One cursor per encoder job. Only an acknowledged block may be followed by
// another. Live pitch and timbre corrections can still replace older frames.
export function movieCursor(layouts: Layout[], live: boolean) {
  return {
    pitchOnly: layouts.length === 1 && layouts[0] === 'pitch',
    live,
    student: { samples: 0, frames: 0 },
    guide: { samples: 0, frames: 0 },
  }
}

export function windowSources(
  { student, guide, duet, lyrics, table }: Sources,
  settings: Settings,
  first: number,
  end: number,
  head: number,
  sent = movieCursor([], false),
) {
  const from = settings.start + first / fps - settings.span
  // A tightly zoomed movie still needs the preceding level measurements.
  // This only extends frame history, never the audio or the visible range.
  const frameStart = guide ? from - dynamicsWindow : from
  const to = settings.start + end / fps
  function portion(track: Track, until: number, limit: number, previous: typeof sent.student) {
    const pad = settings.spectrum.n
    const start = Math.max(0, Math.floor((from - track.start) * SR) - pad)
    const stop = sent.pitchOnly
      ? start
      : Math.max(start, Math.min(limit, Math.ceil((until - track.start) * SR) + pad))
    const [lo, hi] = frameBounds(track.frames, frameStart, until)
    const keepSamples = previous.samples <= stop ? Math.max(0, previous.samples - start) : 0
    const keepFrames = !sent.live && previous.frames <= hi ? Math.max(0, previous.frames - lo) : 0
    previous.samples = stop
    previous.frames = hi
    return {
      start: track.start + start / SR,
      keepSamples,
      keepFrames,
      samples: track.samples.slice(start + keepSamples, stop),
      frames: track.frames.slice(lo + keepFrames, hi),
    }
  }
  return {
    student: portion(student, to, head, sent.student),
    guide: guide && portion(guide, to + settings.span, guide.samples.length, sent.guide),
    // B is used only in the pitch overlay. The mixed audio already includes its gain.
    duet: duet && {
      start: duet.start,
      frames: dataIn(duet, frameStart, to + settings.span),
      samples: new Float32Array(),
    },
    table: table && tableWindow(table, first / fps, end / fps),
    lyrics: lyrics
      ? {
          language: lyrics.language,
          cues: lyrics.cues
            .filter((c) => c.t >= from - 1 && c.t <= to + settings.span + 1)
            .map(({ t, text }) => ({ t, text })),
        }
      : undefined,
  }
}

// Rebuild the same padded, sample-aligned window inside the worker. The
// encoder has finished with the preceding block before its storage is reused.
export function restoreMovieTrack() {
  let pcm = new Float32Array(0)
  let first = 0,
    end = 0
  let frames: Frame[] = []
  return (track: Block['sources']['student']) => {
    const { keepSamples, keepFrames, samples } = track
    if (keepSamples > end - first || keepFrames > frames.length) throw Error('누락된 영상 프레임')
    first = end - keepSamples
    // Reserve two seconds of append space so scrolling normally just moves
    // the read offset. Compact only when the next tail would cross the end.
    if (end + samples.length > pcm.length) {
      const length = keepSamples + samples.length
      if (length > pcm.length) {
        const next = new Float32Array(length + 2 * SR)
        next.set(pcm.subarray(first, end))
        pcm = next
      } else pcm.copyWithin(0, first, end)
      first = 0
      end = keepSamples
    }
    pcm.set(samples, end)
    end += samples.length
    track.samples = pcm.subarray(first, end)
    if (keepFrames) track.frames = frames.slice(-keepFrames).concat(track.frames)
    frames = track.frames
  }
}

// These surfaces are never mounted. Even the fallback on a non-worker browser
// paints into a detached canvas, without reading any pixels from the UI.
function canvas() {
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
}
export function moviePainter(
  layout: Layout,
  aspect: MovieAspect,
  surface: OffscreenCanvas | HTMLCanvasElement = canvas(),
) {
  const { width, height } = movieSize(layout, aspect)
  surface.width = width
  surface.height = height
  // Keep the two source bitmaps on the same side of the GPU boundary as
  // the destination for MediaRecorder and the Android VP8 worker.
  const readback = typeof document !== 'undefined' || /Android/i.test(navigator.userAgent)
  const c = surface.getContext('2d', { alpha: false, willReadFrequently: readback })!
  function cache(): SpectralCache {
    const buffer = canvas()
    if (readback) buffer.getContext('2d', { willReadFrequently: true })
    return { cache: new Map(), buffer }
  }
  const guideCache = cache(),
    voiceCache = cache()
  const readers = new WeakMap<Float32Array, WaveReader>()
  // Keep both edges on whole encoded pixels, including the 2.25x portrait grid.
  const left = aspect === 'portrait' ? 48 : 50,
    right = aspect === 'portrait' ? 12 : aspect === 'standard' ? 14 : 10
  let live: LivePitchRange | undefined

  function paint({ student, guide, duet, lyrics, table }: Sources, settings: Settings, elapsed: number) {
    const {
      w: fullWidth,
      chartWidth: w,
      h,
      scale,
      band,
      metrics,
      pitch: pitchHeight,
      row,
      wave: waveHeight,
      spectrogram: specHeight,
      bands,
    } = movieLayout(
      layout,
      aspect,
      !!lyrics,
      !!guide,
      table?.partials ? 'harmonics' : table ? 'table' : false,
    )
    c.setTransform(scale, 0, 0, scale, 0, 0)
    const time = settings.start + elapsed
    const a = Math.max(settings.start, time - settings.span * 0.68)
    const from = guide ? a - dynamicsWindow : a
    const voice = { ...student, frames: dataIn(student, from, time, false) }
    const point = at(voice.frames, time)
    const s: PitchView & Pick<Studio, 'shown'> = {
      song: { student: voice, guide, duet, lyrics, kind: '', name: '', duration: a + settings.span },
      time,
      bounds: [a, a + settings.span],
      frame: point ?? at(guide?.frames, time),
      student: point,
      liveOn: false,
      conditions: undefined,
      demo: settings.demo,
      showLyrics: false,
      shown: [],
      notes: [],
      prefs: { a4: settings.a4 },
      coach: {
        naming: settings.naming,
        tempo: 1,
        book: { holds: [], sections: [], pitchWindow: settings.pitchWindow },
      },
    }
    c.fillStyle = '#111925'
    c.fillRect(0, 0, fullWidth, h)
    function panel(y: number, size: number, draw: () => void, width = w) {
      c.save()
      c.translate(0, y)
      c.beginPath()
      c.rect(0, 0, width, size)
      c.clip()
      draw()
      c.restore()
    }
    if (pitchHeight) {
      const range =
        settings.pitchWindow ??
        (live ??= new LivePitchRange(settings.a4, settings.guideRange)).read(voice.frames, time)
      panel(0, pitchHeight, () =>
        drawPitch(c, s, w, pitchHeight, left, right, range, true, true, layout === 'pitch', {
          bands,
          texture: settings.texture,
        }),
      )
    }
    if (layout !== 'pitch') {
      function pair(
        y: number,
        track: Track,
        ink: string,
        available: number,
        cache: SpectralCache,
        vocal: boolean,
      ) {
        let read = readers.get(track.samples)
        if (!read) {
          read = waveReader(track.samples)
          readers.set(track.samples, read)
        }
        panel(y, specHeight, () =>
          drawSpectro(c, s, track, settings.spectrum, w, specHeight, left, right, available, cache, ink),
        )
        const size = waveHeight + (vocal ? 20 : 0)
        panel(y + specHeight, size, () =>
          drawWaveform(c, s, track, read, w, size, left, right, available, {
            name: vocal ? settings.voiceLabel : settings.guideLabel,
            ink,
            ruler: vocal,
            decibels: settings.decibels,
            // The movie has a fixed device-pixel grid on every platform.
            pixelColumns: true,
          }),
        )
      }
      if (guide) pair(pitchHeight, guide, guideColor, guide.samples.length, guideCache, false)
      const available = Math.min(voice.samples.length, Math.round((time - voice.start) * SR))
      pair(pitchHeight + (guide ? row : 0), voice, voiceColor, available, voiceCache, true)
    }
    if (table && metrics) drawMovieTable(c, metrics, table, elapsed, settings, !!guide)
    if (lyrics) panel(h - band, band, () => drawCaption(c, lyrics.cues, time, fullWidth, band), fullWidth)
    return surface
  }
  return paint
}
