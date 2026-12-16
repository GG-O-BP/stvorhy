export const SR = 44100
export const step = 0.016
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const db = (amp: number) => 20 * Math.log10(Math.max(0.000001, Math.abs(amp)))
export const midi = (hz: number, a = 440) => 69 + 12 * Math.log2(hz / a)
export const freq = (note: number, a = 440) => a * 2 ** ((note - 69) / 12)
export function keyShift(key: number, backingKey = key, compact = false) {
  const signed = (n: number) => (n > 0 ? '+' + n : String(n))
  if (key === backingKey) return key ? signed(key) + '키' : '원키'
  return compact
    ? signed(key) + '/' + signed(backingKey)
    : '가이드 ' + signed(key) + '키 · 반주 ' + signed(backingKey) + '키'
}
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
  rough: number
  straight: number
  belt: number
  breathy: number
  vowel: string
  bright: number
  breath: number
}
export type Frame = {
  boundary?: 'start' | 'join'
  t: number
  hz: number
  harmonic?: boolean
  confidence?: number
  level: number
  peak: number
  clarity: number
  ring: number
  air: number
  center: number
  ai?: AI
  vibrato?: number
}
export const guideMethods = {
  split: '분리 전 · Mamba B + MF-TFA B',
  rmvpe: '분리 후 · RMVPE',
  solo: '분리 없이 · SwiftF0',
} as const
export type GuideMethod = keyof typeof guideMethods
export type ImportMode = GuideMethod | 'student' | 'bed'

// Original guide timeline. Melody and RMVPE use 100 Hz. SwiftF0 uses 62.5 Hz. Exercises and
// older saved guides can instead supply a reference from their own frames.
export type GuidePitch = {
  hz: Float32Array
  confidence: Float32Array
  solo: boolean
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
  parts?: Track[]
  diction?: (import('./articulation.ts').Diction | null)[]
  samples: Float32Array
  frames: Frame[]
  start: number
  pitch?: GuidePitch
}
export type LyricLanguage = 'ja' | 'ko' | 'multi'
export type Cue = {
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
  lyrics?: { language: LyricLanguage; cues: Cue[] }
  backing?: Float32Array
  bedName?: string
  separated?: boolean
  student?: Track
}
export type Segment = [number, number]
export function at(frames: Frame[] | undefined, t: number): Frame | undefined {
  if (!frames?.length) return
  let lo = 0,
    hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].t < t) lo = mid + 1
    else hi = mid
  }
  const i = lo > 0 && t - frames[lo - 1].t < frames[lo].t - t ? lo - 1 : lo
  if (Math.abs(frames[i].t - t) < 0.08) return frames[i]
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
export function vibrato(frames: Frame[]) {
  const end = frames.at(-1)
  if (!end?.hz) return
  // Live packets and file frames have different cadences. Stay within the
  // current run of voiced pitches and measure time in seconds.
  let start = frames.length - 1
  while (start > 0) {
    const a = frames[start - 1],
      b = frames[start]
    if (!a.hz || b.boundary === 'start' || b.t <= a.t || b.t - a.t > 0.05 || end.t - a.t > 0.62) break
    start--
  }
  const span = end.t - frames[start].t
  if (span < 0.4 || frames.length - start < 16) return
  // Pitch changes over ~64 ms preserve a vibrato cycle and suppress the
  // slower melodic contour. A steady slide has constant velocity.
  const notes = frames.slice(start).map((f) => midi(f.hz))
  const lag = Math.round((0.064 * (notes.length - 1)) / span)
  const changes: number[] = [],
    times: number[] = []
  let movement = 0,
    jumps = 0,
    jumpCount = 0
  for (let i = 1; i < notes.length; i++) {
    const d = Math.abs(notes[i] - notes[i - 1])
    if (d > 1.6) return
    movement += d * d
    if (d >= 0.5) {
      jumps += d * d
      jumpCount++
    }
    if (i >= lag) {
      const a = frames[start + i - lag].t,
        b = frames[start + i].t
      changes.push(((notes[i] - notes[i - lag]) * 0.064) / (b - a))
      times.push((a + b) / 2 - end.t)
    }
  }
  // Exclude alternating flat notes separated by a few abrupt jumps.
  if (jumpCount <= notes.length / 4 && jumps > 0.85 * movement) return
  const n = changes.length,
    mean = changes.reduce((sum, v) => sum + v, 0) / n
  let power = 0
  for (let i = 0; i < n; i++) {
    changes[i] -= mean
    power += changes[i] ** 2 / n
  }
  if (power < 0.06 || power > 4) return
  let best = 0,
    rate = 0
  // Search beyond the accepted band so a slow wobble can't win at its edge.
  for (let hz = 3; hz <= 9.25; hz += 0.25) {
    let a = 0,
      b = 0
    for (let i = 0; i < n; i++) {
      const r = 2 * Math.PI * hz * times[i]
      a += changes[i] * Math.sin(r)
      b += changes[i] * Math.cos(r)
    }
    const strength = (2 * Math.hypot(a, b)) / n
    if (strength > best) {
      best = strength
      rate = hz
    }
  }
  // A shallow modulation needs stronger evidence of periodicity.
  if (rate < 3.75 || rate > 8.5 || span * rate < 2 || best <= 0.4) return
  if (best ** 2 > (best > 0.55 ? 1.15 : 1.8) * power) return rate
}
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
  const ranked = examples
    .map((e) => ({ label: e.label, d: Math.sqrt(e.features.reduce((s, n, i) => s + (n - f[i]) ** 2, 0)) }))
    .sort((a, b) => a.d - b.d)
  const first = ranked[0],
    next = ranked.find((r) => r.label !== first.label)
  if (first.d < 0.28 && next && next.d > first.d + 0.05)
    return techniques.find((name) => name === first.label)
}

type Detection = { labels: Technique[]; custom?: Technique; fallback: '—' | '불확실' }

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
    const brightRing =
      (x.ring > 0.16 && x.air < 0.16) ||
      (ai && ai.bright > 0.9 && ai.breath < 0.5 && x.ring > 0.12 && x.air < 0.5)
    if (custom === '트왱' || (voiced && x.clarity > 0.74 && x.center > 1050 && brightRing))
      labels.push('트왱')

    // Belt and breathy share a softmax. Two scores above 0.55 are impossible.
    // Only accept a split vote with support from both quality estimates.
    const mixed =
      ai && Math.min(ai.belt, ai.breathy) > Math.max(0.3, ai.straight) && ai.bright > 0.6 && ai.breath > 0.55
    const breathy =
      ai &&
      (ai.breathy > 0.55 || (ai.breathy > Math.max(1 / 3, ai.belt, 0.6 * ai.straight) && ai.breath > 0.6))
    if (custom === '브레시' || (voiced && (breathy || mixed))) labels.push('브레시')
    if (custom === '벨팅' || (voiced && ai && (ai.belt > 0.55 || mixed))) labels.push('벨팅')
    if (custom === '비브라토' || x.vibrato) labels.push('비브라토')
    const clean = x.clarity > 0.78 && (labels.length ? ai && ai.rough < 0.3 : !ai || ai.rough < 0.55)
    if (custom === '클린' || (!unclean && clean)) labels.unshift('클린')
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
export function fullLabel(x?: Frame, examples: Example[] = []) {
  const { labels, custom, fallback } = detectTechniques(x, examples)
  return labels.map((t) => (t === custom ? t + '(맞춤)' : t)).join(' · ') || fallback
}
export function describe(x?: Frame, examples: Example[] = []) {
  const { labels, custom } = detectTechniques(x, examples)
  if (!labels.length) return '일정한 소리를 조금 더 길게 내 보세요.'
  const cues: Record<Technique, string> = {
    클린: '뚜렷한 주기성',
    언클린: '왜곡 패턴',
    트왱: '2–4 kHz 집중',
    브레시: '숨소리가 섞인 음색',
    벨팅: '벨팅 예시와 유사',
    비브라토: '초당 ' + x?.vibrato?.toFixed(1) + '회 음높이 변동',
  }
  return labels.map((t) => (t === custom ? '저장한 ' + t + ' 예시와 유사' : cues[t])).join(' · ')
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
