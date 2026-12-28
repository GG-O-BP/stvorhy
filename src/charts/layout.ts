export const layouts = ['pitch', 'spectrum', 'combined'] as const
export type Layout = (typeof layouts)[number]
// Microphone-only views are not movie/export formats.
export const views = [...layouts, 'tract'] as const
export type View = (typeof views)[number]
export const layoutNames = {
  pitch: '피치-볼륨',
  spectrum: '스펙트로그램-파형',
  combined: '통합',
}
export const viewNames = { ...layoutNames, tract: '성도 추정' }

// Analysis overlays are export options, independent of the live tabs and encoders.
export const movieOptions = {
  pitch: { layout: 'pitch', name: layoutNames.pitch, analysis: false },
  spectrum: { layout: 'spectrum', name: layoutNames.spectrum, analysis: false },
  spectrumTable: { layout: 'spectrum', name: '스펙트로그램-파형 + 음향 분석(수치표)', analysis: 'table' },
  spectrumHarmonics: {
    layout: 'spectrum',
    name: '스펙트로그램-파형 + 음향 분석(수치표) + 주파수 스펙트럼·배음 레벨',
    analysis: 'harmonics',
  },
  combined: { layout: 'combined', name: layoutNames.combined, analysis: false },
  combinedTable: { layout: 'combined', name: '통합 + 음향 분석(수치표)', analysis: 'table' },
  combinedHarmonics: {
    layout: 'combined',
    name: '통합 + 음향 분석(수치표) + 주파수 스펙트럼·배음 레벨',
    analysis: 'harmonics',
  },
} as const
export type MovieChoice = keyof typeof movieOptions
type Analysis = (typeof movieOptions)[MovieChoice]['analysis']
export const movieChoices = Object.keys(movieOptions) as MovieChoice[]

// The original sizes stay available for the low-cost recording path.
export const movieAspects = ['standard', 'landscape', 'portrait', 'tall', 'square'] as const
export type MovieAspect = (typeof movieAspects)[number]
export const movieFormats = {
  standard: { name: '기본', ratio: '', width: 960, height: 540, units: 800, combinedShare: 0.44, seconds: 8 },
  landscape: {
    name: '가로형',
    ratio: '16:9',
    width: 1920,
    height: 1080,
    units: 800,
    combinedShare: 0.48,
    seconds: 8,
  },
  portrait: {
    name: '세로형',
    ratio: '4:5',
    width: 1080,
    height: 1350,
    units: 480,
    combinedShare: 0.52,
    seconds: 6,
  },
  tall: {
    name: '세로형',
    ratio: '9:16',
    width: 1080,
    height: 1920,
    units: 450,
    combinedShare: 0.56,
    seconds: 4,
  },
  square: {
    name: '정사각형',
    ratio: '1:1',
    width: 1080,
    height: 1080,
    units: 540,
    combinedShare: 0.52,
    seconds: 6,
  },
} as const

export function movieSize(layout: Layout, aspect: MovieAspect) {
  const { width, height } = movieFormats[aspect]
  return { width, height: aspect === 'standard' && layout === 'combined' ? 1080 : height }
}

// Logical coordinates keep the labels and strokes large enough on a phone.
// There is one common x axis, even when two voices share a short, wide frame.
export function movieLayout(
  layout: Layout,
  aspect: MovieAspect,
  captions: boolean,
  guide: boolean,
  analysis: Analysis = false,
) {
  const { width, height } = movieSize(layout, aspect)
  const combined = layout === 'combined'
  const harmonics = analysis === 'harmonics'
  const { units, combinedShare } = movieFormats[aspect]
  // Keep both spectra legible when pitch, the table and captions share the frame.
  let w: number = units
  if (combined && aspect === 'landscape') w = 960
  if (combined && analysis && aspect === 'square') w = harmonics ? 840 : 720
  if (combined && analysis && aspect === 'portrait') w = harmonics ? 640 : 540
  const scale = width / w
  const h = height / scale
  // A caption-free pause still occupies the same band as the rest of the song.
  const band = captions ? (aspect === 'standard' ? 64 : aspect === 'landscape' ? 56 : 60) : 0
  // Wide movies put analysis to the right. Other shapes reserve a strip
  // above the full-width captions, with enough room for the spectrum.
  const side = !!analysis && width > height
  const sideWidth = harmonics ? Math.round(w * (guide ? 0.49 : 0.42)) : guide ? 260 : 205
  const chartWidth = side ? w - sideWidth : w
  const strip = harmonics ? Math.max(232, Math.round(w * 0.4)) : Math.max(174, Math.round(w * 0.3))
  const tableHeight = !analysis ? 0 : side ? h - band : strip
  const charts = h - band - (side ? 0 : tableHeight)
  const metrics = analysis
    ? {
        x: side ? chartWidth : 0,
        y: side ? 0 : charts,
        width: side ? w - chartWidth : w,
        height: tableHeight,
        side,
      }
    : undefined
  const share = analysis && !side ? Math.min(combinedShare, 0.48) : combinedShare
  const pitch = combined ? Math.floor(charts * (share + (guide ? 0 : 0.09))) : layout === 'pitch' ? charts : 0
  const row = layout === 'pitch' ? 0 : (charts - pitch - 20) / (guide ? 2 : 1)
  const wave = Math.round(row * (row < 135 ? 0.3 : row > 270 ? 0.25 : 0.29))
  const bands = {
    deviation: Math.max(50, pitch * (combined ? 0.19 : 0.17)),
    level: Math.max(28, pitch * (combined ? 0.115 : 0.12)),
  }
  return { w, h, scale, band, charts, chartWidth, metrics, pitch, row, wave, spectrogram: row - wave, bands }
}

export const compactPitchQuery = '(max-width: 767px), (max-height: 500px)'
