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
  const window = frames.slice(-64),
    end = window.at(-1)
  if (!end?.hz || window.length < 25 || end.t - window[0].t < 0.58) return
  const f = window.filter((x) => x.hz > 0)
  if (f.length < 0.9 * window.length) return
  const m = f.map((x) => midi(x.hz)),
    avg = m.reduce((a, b) => a + b, 0) / m.length
  if (Math.max(...m) - Math.min(...m) > 2.8) return
  let best = 0,
    rate = 0
  for (let hz = 3.75; hz <= 8.5; hz += 0.25) {
    let a = 0,
      b = 0
    for (let j = 0; j < f.length; j++) {
      const r = 2 * Math.PI * hz * (f[j].t - end.t)
      a += (m[j] - avg) * Math.sin(r)
      b += (m[j] - avg) * Math.cos(r)
    }
    const strength = (2 * Math.hypot(a, b)) / f.length
    if (strength > best) {
      best = strength
      rate = hz
    }
  }
  const sd = Math.sqrt(m.reduce((s, n) => s + (n - avg) ** 2, 0) / m.length)
  return best > 0.12 && best > sd ? rate : undefined
}
export const techniques = ['클린', '언클린', '트왱', '브레시', '벨팅', '비브라토']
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
export function label(x?: Frame, examples: Example[] = []) {
  if (!x || x.level < -65 || (!x.hz && !x.ai)) return '—'
  if (examples.length >= 2 && new Set(examples.map((e) => e.label)).size > 1) {
    const f = features(x)
    const ranked = examples
      .map((e) => ({ label: e.label, d: Math.sqrt(e.features.reduce((s, n, i) => s + (n - f[i]) ** 2, 0)) }))
      .sort((a, b) => a.d - b.d)
    if (ranked[0].d < 0.28 && ranked.find((r) => r.label !== ranked[0].label)!.d > ranked[0].d + 0.05)
      return ranked[0].label + ' · 맞춤'
  }
  if (x.ai && x.ai.rough > 0.7 && x.clarity < 0.88) return '언클린'
  if (!x.hz) return '불확실'
  if (x.vibrato) return '비브라토'
  if (x.ring > 0.16 && x.air < 0.16 && x.clarity > 0.74 && x.center > 1050) return '트왱'
  if (x.ai && x.ai.breathy > 0.55) return '브레시'
  if (x.ai && x.ai.belt > 0.55) return '벨팅'
  if (x.clarity > 0.78 && (!x.ai || x.ai.rough < 0.55)) return '클린'
  return '불확실'
}
export function fullLabel(x?: Frame, examples: Example[] = []) {
  const main = label(x, examples)
  if (
    x?.ai &&
    x.hz &&
    x.clarity > 0.78 &&
    x.ai.rough < 0.3 &&
    ['트왱', '브레시', '벨팅', '비브라토'].includes(main)
  )
    return '클린 · ' + main
  return main
}
export function describe(x?: Frame, examples: Example[] = []) {
  const t = label(x, examples)
  if (t.endsWith('맞춤')) return '저장한 발성의 주기성·주파수 분포와 유사합니다.'
  switch (t) {
    case '클린':
      return '주기성이 높고 음높이가 뚜렷해요.'
    case '언클린':
      return '비주기적 성분과 왜곡 패턴이 관찰돼요.'
    case '트왱':
      return '2–4 kHz에 에너지가 집중된 밝은 소리예요.'
    case '브레시':
      return '숨소리가 섞인 음색과 유사해요.'
    case '벨팅':
      return '벨팅 학습 샘플과 유사한 음색이에요.'
    case '비브라토':
      return '음높이가 초당 ' + x?.vibrato?.toFixed(1) + '회 변해요.'
    default:
      return '일정한 소리를 조금 더 길게 내 보세요.'
  }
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
