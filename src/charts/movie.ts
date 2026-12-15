import { at, SR, type Song, type Track } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { dataIn, drawPitch, guideColor, voiceColor, type PitchView } from './pitch.ts'
import { drawSpectro, spectrumSettings, type SpectralCache } from './spectral.ts'

export type Layout = 'normal' | 'expert' | 'combined'
export const fps = 24
export const width = 960
export const height = (layout: Layout) => (layout === 'combined' ? 1080 : 540)

export function movieSettings(s: Studio) {
  return {
    start: s.song.student!.start,
    span: Math.max(2, Math.min(8, s.zoom)),
    spectrum: spectrumSettings(),
    demo: s.demo,
    a4: s.conditions?.a4 ?? s.prefs.a4,
    naming: s.coach.naming,
    pitchWindow: s.coach.book.pitchWindow,
    showLyrics: s.showLyrics,
  }
}
type Settings = ReturnType<typeof movieSettings>
export type Sources = Pick<Song, 'guide' | 'lyrics'> & { student: Track }
export type Block = {
  settings: Settings
  sources: Sources
  layouts: Layout[]
  first: number
  end: number
  duration: number
  recording: boolean
}
export type Packet = { data: Uint8Array; type: EncodedVideoChunkType; timestamp: number; duration: number }

// Transfer only a rolling window, including FFT padding. Leave the microphone,
// guide and level controls entirely on the transport side.
export function windowSources(
  { student, guide, lyrics }: Sources,
  settings: Settings,
  first: number,
  end: number,
  head: number,
): Sources {
  const from = settings.start + first / fps - settings.span
  const to = settings.start + end / fps
  function portion(track: Track, until: number, limit: number) {
    const pad = settings.spectrum.n
    const start = Math.max(0, Math.floor((from - track.start) * SR) - pad)
    const stop = Math.min(limit, Math.ceil((until - track.start) * SR) + pad)
    return {
      start: track.start + start / SR,
      samples: track.samples.slice(start, Math.max(start, stop)),
      frames: dataIn(track, from, until),
    }
  }
  return {
    student: portion(student, to, head),
    guide: guide && portion(guide, to + settings.span, guide.samples.length),
    lyrics:
      settings.showLyrics && lyrics
        ? {
            language: lyrics.language,
            cues: lyrics.cues
              .filter((c) => c.t >= from - 1 && c.t <= to + settings.span + 1)
              .map(({ t, text }) => ({ t, text })),
          }
        : undefined,
  }
}

// These surfaces are never mounted. Even the fallback on a non-worker browser
// paints into a detached canvas, without reading any pixels from the UI.
function canvas() {
  return typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
}
const cache = (): SpectralCache => ({ cache: new Map(), buffer: canvas() })
export function moviePainter(layout: Layout, surface: OffscreenCanvas | HTMLCanvasElement = canvas()) {
  surface.width = width
  surface.height = height(layout)
  const c = surface.getContext('2d', { alpha: false })!
  const guideCache = cache(),
    voiceCache = cache()
  const w = 800,
    h = 450,
    left = 50,
    right = 14
  const scale = width / w
  c.setTransform(scale, 0, 0, scale, 0, 0)

  function paint({ student, guide, lyrics }: Sources, settings: Settings, elapsed: number) {
    const time = settings.start + elapsed
    const a = Math.max(settings.start, time - settings.span * 0.68)
    const voice = { ...student, frames: dataIn(student, a, time).filter((f) => f.t <= time) }
    const point = at(voice.frames, time)
    const s: PitchView & Pick<Studio, 'shown'> = {
      song: { student: voice, guide, lyrics, kind: '', name: '', duration: a + settings.span },
      time,
      bounds: [a, a + settings.span],
      frame: point ?? at(guide?.frames, time),
      student: point,
      liveOn: false,
      conditions: undefined,
      demo: settings.demo,
      showLyrics: settings.showLyrics,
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
    c.fillRect(0, 0, w, layout === 'combined' ? 2 * h : h)
    function panel(y: number, size: number, draw: () => void) {
      c.save()
      c.translate(0, y)
      c.beginPath()
      c.rect(0, 0, w, size)
      c.clip()
      draw()
      c.restore()
    }
    if (layout !== 'expert') panel(0, h, () => drawPitch(c, s, w, h, left, right))
    if (layout !== 'normal') {
      const y = layout === 'combined' ? h : 0
      const row = guide ? h / 2 : h
      if (guide)
        panel(y, row, () =>
          drawSpectro(c, s, guide, settings.spectrum, w, row, left, right, guide.samples.length, guideCache, {
            ink: guideColor,
          }),
        )
      const available = Math.min(voice.samples.length, Math.round((time - voice.start) * SR))
      panel(y + h - row, row, () =>
        drawSpectro(c, s, voice, settings.spectrum, w, row, left, right, available, voiceCache, {
          ink: voiceColor,
        }),
      )
    }
    return surface
  }
  return paint
}
