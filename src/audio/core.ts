import type { TwangResonance } from './resonance.ts'

export const SR = 44100
export const step = 0.016
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const db = (amp: number) => 20 * Math.log10(Math.max(0.000001, Math.abs(amp)))
export const midi = (hz: number, a = 440) => 69 + 12 * Math.log2(hz / a)
export const freq = (note: number, a = 440) => a * 2 ** ((note - 69) / 12)
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export function noteName(note: number) {
  const n = Math.round(note)
  return Number.isFinite(n) && n >= 0 ? names[n % 12] + (Math.floor(n / 12) - 1) : '—'
}
export function keyLabel(n: number, style = 0) {
  if (!Number.isFinite(n) || n < 0) return '—'
  n = Math.round(n)
  if (!style) return noteName(n)
  const names = style > 1 ? ['도', '레', '미', '파', '솔', '라', '시'] : ['C', 'D', 'E', 'F', 'G', 'A', 'B']
  const white = [0, 2, 4, 5, 7, 9, 11],
    i = white.indexOf(n % 12),
    flat = style % 2
  const pos = i < 0 ? white.indexOf((n % 12) + (flat ? 1 : -1)) : i
  return names[pos] + (i < 0 ? (flat ? '♭' : '♯') : '') + (Math.floor(n / 12) - 1)
}
export const seconds = (t: number, precise = false) => {
  const z = Math.max(0, Math.round(t * 100))
  return (
    String(Math.floor(z / 6000)).padStart(2, '0') +
    ':' +
    String(Math.floor(z / 100) % 60).padStart(2, '0') +
    (precise ? '.' + String(z % 100).padStart(2, '0') : '')
  )
}
export type AI = {
  gt?: number[]
  timbre?: { belt: number; breathy: number }
  rough: number
  straight: number
  belt: number
  breathy: number
  vowel: string
  bright: number
  breath: number
}
export type Frame = {
  leak?: boolean
  preview?: number
  boundary?: 'start' | 'join'
  stars?: number
  game?: { index: number; pitch: number }
  t: number
  hz: number
  harmonic?: boolean
  confidence?: number
  level: number
  peak: number
  clarity: number
  alternatePeriod?: { hz: number; clarity: number }
  // Analyzed frames carry null if the two estimates could not agree.
  // Existing recordings and synthetic guides may lack the field altogether.
  resonance?: TwangResonance | null
  ring: number
  midBand?: number
  air: number
  center: number
  ai?: AI
  vibrato?: number
}
export const pitchModelNames = {
  split: 'Mamba B + MF-TFA B',
  rmvpe: 'RMVPE',
  fcpe: 'FCPE',
  swift: 'SwiftF0',
  mftfa: 'MF-TFA B',
} as const
export const guideMethods = {
  split: `분리 전 · ${pitchModelNames.split}`,
  rmvpe: `분리 후 · ${pitchModelNames.rmvpe}`,
  fcpe: `분리 후 · ${pitchModelNames.fcpe}`,
  swift: `분리 후 · ${pitchModelNames.swift}`,
  mftfa: `분리 전 · ${pitchModelNames.mftfa}`,
  solo: `분리 없이 · ${pitchModelNames.swift}`,
} as const
export type GuideMethod = keyof typeof guideMethods
export function guideMethodLabel(method: GuideMethod, separated = false) {
  if (separated && (method === 'split' || method === 'mftfa')) return `분리 후 · ${pitchModelNames[method]}`
  return guideMethods[method]
}
export type ImportMode = GuideMethod | 'student' | 'bed'

// Original guide timeline. Melody and RMVPE use 100 Hz. SwiftF0 uses 62.5 Hz. Exercises and
// older saved guides can instead supply a reference from their own frames.
export type GuidePitch = {
  hz: Float32Array
  confidence: Float32Array
  solo: boolean
  refined?: boolean
  afterSeparation?: boolean
  frameRate?: number
  method?: GuideMethod
}
export function pitchFromFrames(frames: Frame[], tempo = 1, key = 0): GuidePitch {
  const ratio = 2 ** (-key / 12)
  return {
    hz: Float32Array.from(frames, (f) => f.hz * ratio),
    confidence: frames.some((f) => f.confidence != null)
      ? Float32Array.from(frames, (f) => f.confidence ?? 0)
      : new Float32Array(),
    solo: false,
    frameRate: 1 / (step * tempo),
  }
}
export type Track = {
  // Optional second channel from an explicit dry/effect recording. Playback only.
  effectReturn?: Float32Array
  preRoll?: Float32Array
  selected?: string
  priorFrames?: Frame[]
  priorEngine?: string
  originalFrames?: Frame[]
  originalEngine?: string
  engine?: string
  fallback?: string
  parts?: Track[]
  diction?: (import('./articulation.ts').Diction | null)[]
  samples: Float32Array
  frames: Frame[]
  start: number
  pitch?: GuidePitch
}
export type LyricLanguage = 'ja' | 'ko' | 'multi'
export type MoraTiming = { roman: string; offset: number }
export type Cue = {
  /** Relative seconds on the audio clock. Only populated for actually aligned emissions. */
  mora?: MoraTiming[]
  kana?: string
  spoken?: string
  readingKo?: string
  /** Absolute, user confirmed onsets, or the authored rhythm of a synthetic exercise. */
  marks?: number[]
  planned?: boolean
  /** End of the last authored mora in this cue, before the recording tail. */
  plannedEnd?: number
  stress?: boolean
  strongBeat?: boolean
  repeat?: [number, number]
  response?: boolean
  lang?: 'ja' | 'en' | 'other'
  accent?: string
  allowed?: string
  turns?: number[]
  adlib?: boolean
  direction?: string
  locked?: boolean
  melisma?: number[]
  t: number
  text: string
  ipa?: string
  original?: string
  meaning?: string
  breath?: string
  alternate?: string
  diction?: string
  consonant?: number
  vowel?: number
  coda?: number
  alignment?: import('./articulation.ts').Diction
}
export const songFields = [
  '가수',
  '작곡가',
  '언어',
  '배역',
  '시대',
  '공연 목적',
  '내 선곡 이유',
  '갈래',
] as const
export type Catalog = Partial<Record<(typeof songFields)[number], string>>
export type MixLevels = {
  guide: number
  backing: number
  student: number
  duet?: number
  reverb?: number
  bgv?: number
}
export type Song = {
  catalog?: Catalog
  pulse?: import('../coach/meter.ts').Pulse
  groove?: import('../coach/groove.ts').Groove
  sheet?: import('../coach/score.ts').Sheet
  follow?: import('../coach/followMap.ts').FollowMap
  uid?: string
  name: string
  kind: string
  duration: number
  guide?: Track
  // UNMIXX lead B shares the exact clock of lead A (guide).
  duet?: Track
  // Guide A plus shared reverb, on the exact sample grid of guide.samples.
  wetGuide?: Float32Array
  lyrics?: { language: LyricLanguage; cues: Cue[] }
  backing?: Float32Array
  // Independent backing vocals follow the lead, even with a replacement bed.
  bgv?: Float32Array
  // Legacy arrangement tools use a chorus already included in backing.
  backingVocals?: Float32Array
  bedName?: string
  separated?: boolean
  reference?: import('./match.ts').Signature
  student?: Track
}
// Lyrics and backing alignment need the full lead, independent of mixer gain.
export function leadSamples(guide: Float32Array, duet?: Float32Array) {
  if (!duet) return guide
  const vocals = guide.slice()
  for (let i = 0; i < vocals.length; i++) vocals[i] += duet[i]
  return vocals
}
export type Segment = [number, number]
// First frame at or after t, or frames.length past the end.
export function frameIndex(frames: Frame[], t: number) {
  let lo = 0,
    hi = frames.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].t < t) lo = mid + 1
    else hi = mid
  }
  return lo
}
function nearest(frames: Frame[], t: number, next: number) {
  const i =
    next > 0 && (next === frames.length || t - frames[next - 1].t < frames[next].t - t) ? next - 1 : next
  const f = frames[i]
  if (f && Math.abs(f.t - t) < 0.08) return f
}
export function at(frames: Frame[] | undefined, t: number): Frame | undefined {
  if (frames?.length) return nearest(frames, t, frameIndex(frames, t))
}

// Successive pixels and scoring targets usually advance by zero or one
// frame. Seek for large jumps, preserving at()'s later-frame tie break.
export function frameReader(frames: Frame[]) {
  let next = 0
  return (t: number) => {
    if ((next && frames[next - 1].t >= t) || (next + 8 < frames.length && frames[next + 8].t < t))
      next = frameIndex(frames, t)
    else while (next < frames.length && frames[next].t < t) next++
    return nearest(frames, t, next)
  }
}
export function rms(x: Float32Array) {
  let power = 0,
    peak = 0
  for (let i = 0; i < x.length; i++) {
    power += x[i] ** 2
    peak = Math.max(peak, Math.abs(x[i]))
  }
  return { level: db(Math.sqrt(power / Math.max(1, x.length))), peak: db(peak) }
}
export { vibrato } from './vibrato.ts'
export const techniques = ['클린', '언클린', '트왱', '브레시', '벨팅', '비브라토'] as const
export type Technique = (typeof techniques)[number]
export type Example = { label: string; features: number[] }
export function features(x: Frame) {
  return [
    x.clarity,
    Math.sqrt(x.ring),
    Math.sqrt(x.air),
    x.center / 3500,
    x.ai?.rough ?? 0.5,
    x.ai?.breath ?? 0,
    x.ai?.bright ?? 0,
  ]
}

function matchExample(x: Frame, examples: Example[]) {
  if (examples.length < 2) return
  const f = features(x)
  // Only the closest example of a different label can veto the winner.
  let label: string | undefined,
    best = Infinity,
    other = Infinity
  for (const example of examples) {
    let sum = 0
    for (let i = 0; i < example.features.length; i++) sum += (example.features[i] - f[i]) ** 2
    const d = Math.sqrt(sum)
    if (d < best) {
      if (example.label !== label) other = best
      best = d
      label = example.label
    } else if (example.label !== label && d < other) other = d
  }
  if (best < 0.28 && other < Infinity && other > best + 0.05) return techniques.find((name) => name === label)
}

type Detection = { labels: Technique[]; custom?: Technique; fallback: '—' | '불확실' }

// Return the evidence that actually triggered the label, so the readout
// cannot attribute a low resonance to a different band.
function twangCue(x: Frame, unclean = false) {
  const { ai, midBand, ring, air, alternatePeriod, resonance } = x
  // A strong autocorrelation at a different octave is not supporting
  // evidence. Compare against the current pitch, including live corrections.
  const clarity =
    alternatePeriod && Math.abs(alternatePeriod.hz - x.hz) < x.hz * 0.04
      ? Math.max(x.clarity, alternatePeriod.clarity)
      : x.clarity
  if (resonance?.shape && !unclean && ai && x.hz >= 60 && x.hz <= 500 && (x.confidence ?? 1) >= 0.5) {
    const { f1, f2, f3, shape } = resonance
    // Reject unresolved harmonic peaks before trusting the formant profile.
    if (f1 >= 1.5 * x.hz && f2 - f1 > x.hz && f3 - f2 > x.hz) {
      if (shape === 'compact' && clarity > 0.9 && ai.bright > 0.5 && ai.breath < 0.5)
        return '공명 간격과 고역 집중'
      if (shape === 'upper' && clarity > 0.75 && x.center > 1050 && ai.bright > 0.85 && ai.breath < 0.55)
        return '두 번째와 세 번째 공명 대역에 집중'
    }
  }
  if (x.center > 1050) {
    // An isolated vowel resonance can produce a large band ratio on its own.
    const isolated = ai && air < 0.005 && ai.belt < 0.1 && ai.bright <= 0.85
    const strong = !isolated && ring > 0.16 && air < 0.16 && clarity > 0.74
    const bright = ai && ai.bright > 0.9 && ai.breath < 0.5 && ring > 0.1 && air < 0.6 && clarity > 0.7
    const unsupported = air < 0.001 && (ai?.belt ?? 0) < 0.1
    if (!unsupported && (strong || bright)) return '2–4 kHz 집중'
    if (
      ai &&
      (midBand ?? 0) > 0.55 &&
      clarity > 0.74 &&
      x.center > 1100 &&
      ai.bright > 0.5 &&
      ai.breath < 0.45 &&
      ai.belt > 0.6
    )
      return '1–2 kHz 집중과 밝은 음색'
  }
  // Rounded vowels can concentrate most power below 1 kHz. Check for
  // energy across the upper bands without requiring a belt score.
  if (
    !unclean &&
    ai &&
    midBand != null &&
    clarity > 0.9 &&
    ai.bright > 0.6 &&
    ai.breath < 0.5 &&
    midBand + ring + air < 0.25 &&
    ring + air > 0.018 &&
    air > 0.003 &&
    (midBand > 0.01 || air > ring)
  )
    return '1 kHz 아래 공명과 밝은 고역'
}

export function detectTechniques(x?: Frame, examples: Example[] = []): Detection {
  if (!x || x.level < -65 || (!x.hz && !x.ai)) return { labels: [], fallback: '—' }
  const labels: Technique[] = []
  const ai = x.ai
  const match = matchExample(x, examples)
  const custom = x.hz || match === '언클린' ? match : undefined
  const rough = ai && ai.rough > 0.7 && x.clarity < (ai.rough > 0.95 ? 0.96 : 0.88)
  const unclean = custom === '언클린' || (custom !== '클린' && rough)
  if (unclean) labels.push('언클린')
  if (x.hz) {
    // A recovered harmonic pitch alone is weak evidence for another timbre.
    const voiced = !x.harmonic && (!unclean || x.clarity > 0.74)
    if (custom === '트왱' || (voiced && twangCue(x, unclean))) labels.push('트왱')

    // Belt and breathy share a softmax. Two scores above 0.55 are impossible.
    // Only accept a split vote with support from both quality estimates.
    const mixed =
      ai && Math.min(ai.belt, ai.breathy) > Math.max(0.3, ai.straight) && ai.bright > 0.6 && ai.breath > 0.55
    // Supplement the single-style scores with two independent spectral
    // estimates. Never let a competing label veto a strong belt score.
    const support = !unclean && ai?.timbre
    const breathy =
      ai &&
      (support
        ? 0.65 * support.breathy + 0.35 * ai.breathy > 0.55
        : ai.breathy > 0.55 || (ai.breathy > Math.max(1 / 3, ai.belt, 0.6 * ai.straight) && ai.breath > 0.6))
    // A loud straight vowel can resemble a belt to the spectral model.
    // Only use it to add a belt if the original model also offers evidence.
    const additionalBelt =
      support &&
      ai.straight < 0.45 &&
      (ai.belt > 0.15 || ai.bright > 0.7) &&
      0.6 * support.belt + 0.4 * ai.belt > (ai.belt > 0.3 ? 0.35 : 0.45)
    // A strong upper resonance can also raise the roughness score. In that
    // case require support from both belt models, even for an unclean note.
    const resonantBelt =
      ai?.timbre && x.ring > 0.16 && ai.straight < 0.5 && ai.belt > 0.2 && ai.timbre.belt > 0.65
    const belt = ai && (ai.belt > 0.55 || additionalBelt || resonantBelt)
    if (custom === '브레시' || (voiced && (breathy || mixed))) labels.push('브레시')
    if (custom === '벨팅' || (voiced && (belt || mixed))) labels.push('벨팅')
    if (custom === '비브라토' || (x.stars == null ? x.vibrato : x.stars > 0.85)) labels.push('비브라토')
    const clean = x.clarity > 0.78 && (labels.length ? ai && ai.rough < 0.3 : !ai || ai.rough < 0.55)
    if (custom === '클린' || (!unclean && clean)) labels.unshift('클린')
  } else if (
    !unclean &&
    !x.harmonic &&
    x.clarity > 0.8 &&
    ai?.timbre &&
    ai.breathy > 0.6 &&
    ai.timbre.breathy > 0.8 &&
    ai.breath > 0.6
  ) {
    // Both timbre models can agree on a breathy vowel even when the pitch
    // tracker abstains. Keep the pitch gap and all pitch-dependent labels off.
    labels.push('브레시')
  }
  return { labels, custom, fallback: '불확실' }
}

// Preserve the scalar decision for callers that need a single representative.
export function label(x?: Frame, examples: Example[] = []) {
  const { labels, custom, fallback } = detectTechniques(x, examples)
  if (custom) return custom + ' · 맞춤'
  return (
    (['언클린', '비브라토', '트왱', '브레시', '벨팅', '클린'] as const).find((t) => labels.includes(t)) ??
    fallback
  )
}
export function fullLabel(x?: Frame, examples: Example[] = [], translate = (key: string) => key) {
  const { labels, custom, fallback } = detectTechniques(x, examples)
  return (
    labels.map((t) => translate(t) + (t === custom ? translate('(맞춤)') : '')).join(' · ') ||
    translate(fallback)
  )
}
export function describe(x?: Frame, examples: Example[] = [], translate = (key: string) => key) {
  const { labels, custom } = detectTechniques(x, examples)
  if (!labels.length) return translate('일정한 소리를 조금 더 길게 내 보세요.')
  const cues: Record<Technique, string> = {
    클린: '뚜렷한 주기성',
    언클린: '왜곡 패턴',
    트왱: (x && twangCue(x, labels.includes('언클린'))) ?? '',
    브레시: '숨소리가 섞인 음색',
    벨팅: '벨팅 예시와 유사',
    비브라토: translate('초당 {}회 음높이 변동').replace('{}', x?.vibrato?.toFixed(1) ?? '—'),
  }
  return labels
    .map((t) =>
      t === custom ? translate('저장한 {} 예시와 유사').replace('{}', translate(t)) : translate(cues[t]),
    )
    .join(' · ')
}
export function youtubeId(source: string) {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(source) ? source : 'https://' + source)
  } catch {
    return
  }
  const host = url.hostname.replace(/^(www\.|music\.|m\.)/, '')
  const p = url.pathname.split('/')
  const id =
    host === 'youtu.be'
      ? p[1]
      : host === 'youtube.com' || host === 'youtube-nocookie.com'
        ? p[1] === 'watch'
          ? url.searchParams.get('v')
          : ['shorts', 'live', 'embed'].includes(p[1])
            ? p[2]
            : null
        : null
  if (id && /^[-\w]{11}$/.test(id)) return id
}
