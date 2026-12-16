import type { Segment, Song } from '../audio/core.ts'
import type { Summary } from '../history.ts'
import type { Original } from '../library.ts'

export type Pattern = {
  turn?: number
  rest?: number
  name: string
  score: string
  root: number
  bpm: number
  rounds: number
  shift: number
  vowel: string
}
export type Setting = {
  source: string
  title: string
  range: Segment
  tempo: number
  key: number
  backingKey?: number
  offset: number
  mix: Record<'guide' | 'backing' | 'student', number>
  count: number
  bpm: number
}
export type Section = Setting & {
  commands?: import('./follow.ts').Direction[]
  id: string
  label: string
  lead: number
  tail: number
}
export type Assignment = Setting & {
  attempt?: '자유 재시도' | '한 번만 확인'
  aid?: '설정 유지' | '첫 음만' | '시범 전체' | '시창' | '가사만' | '무반주'
  prompt?: string
  origin?: string
  paper?: string
  clip?: { id: string; name: string; type: 'video' | 'audio' }
  id: string
  goal: string
  repeats: number
  criteria: string
  demo?: string
  due: string
  submission?: string
  receipt?: string
  prior?: import('./submissions.ts').PriorSubmission[]
  submittedAt?: number
  answeredAt?: number
  replies?: { id: string; at: number; reply: string; receipt: string }[]
  question?: string
  reply?: string
}
export type Comment = {
  id: string
  take: string
  range: Segment
  author: string
  text: string
  media?: 'audio' | 'video'
  parent?: string
  sync?: number
  loop?: Segment
  marks?: { t: number; text: string }[]
}
export type Material = { song: Song; raw?: Original }
export type LessonTemplate = {
  name: string
  goal: string
  criteria: string
  repeats: number
  minutes: number
  order: number[]
  focus: number
  genre: string
  intent: string
}
// Only fields explicitly authored for reuse can travel between learners.
export function template(t: LessonTemplate): LessonTemplate {
  const { name, goal, criteria, repeats, minutes, order, focus, genre, intent } = t
  return { name, goal, criteria, repeats, minutes, order: [...order], focus, genre, intent }
}
export type Book = {
  speech?: import('./acoustics.ts').Speech
  study?: import('./study.ts').Progress[]
  course?: import('./course.ts').Course
  classes?: { at: number; values: number[] }[]
  clock?: import('./course.ts').LessonClock
  journal?: { date: string; take?: string; note: string; next: string; minutes: number }[]
  comps?: import('./comp.ts').Playlist[]
  readings?: { id: string; source: string; name: string; mode: string }[]
  grids?: { source: string; grid: import('./textgrid.ts').Grid }[]
  sight?: import('./sight.ts').Prompt
  pitchWindow?: Segment
  sweep?: number
  liveView?: '그래프' | '건반' | '악보'
  naming?: number
  templates?: LessonTemplate[]
  teacher: boolean
  target: string
  level: string
  minutes: number
  focus: number
  plan: string
  next: string
  privateNote: string
  problems: { date: string; text: string }[]
  comfort?: Segment
  cues?: { name: string; notes: number[] }[]
  ear: import('./ear.ts').EarLog
  holds: { source: string; t: number }[]
  patterns: Pattern[]
  sections: Section[]
  tasks: Assignment[]
  comments: Comment[]
  sets: { id: string; name: string; take: string; cue: string; range: Segment }[]
  marks: { take: string; range: Segment; genre: string; purpose: string; grades: string[] }[]
  sheets: import('./page.ts').PaperFile[]
  pinned: string
  big: boolean
  pedal: string
  cueSound: boolean
  order: number[]
  genre: string
  intent: string
  expression: string
  freeTime: boolean
  part: string
  breathB: boolean
  voices?: import('./ensemble.ts').Part[]
  mixed?: boolean
  adaptive?: boolean
  examples?: string[]
}
export function blank(): Book {
  return {
    teacher: false,
    target: '',
    level: '입문',
    minutes: 10,
    focus: 1,
    plan: '',
    next: '',
    privateNote: '',
    problems: [],
    ear: { done: 0, correct: 0 },
    holds: [],
    patterns: [],
    sections: [],
    tasks: [],
    comments: [],
    sets: [],
    marks: [],
    sheets: [],
    pinned: '',
    big: false,
    pedal: '',
    cueSound: false,
    order: [0, 1, 2],
    genre: '팝',
    intent: '따라 부르기',
    expression: '',
    freeTime: false,
    part: '주선율',
    breathB: false,
  }
}
export const storageKey = (p: string) => 'stvorhy-coach-v1/' + p
export function readBook(p: string): Book {
  try {
    return { ...blank(), ...JSON.parse(localStorage.getItem(storageKey(p)) ?? '{}') }
  } catch {
    return blank()
  }
}
export const isModel = (r?: Summary) => r?.role === '강사 시범' || r?.role === '낭독'
export const sameTake = (a: Summary, b: Summary) => {
  const x = a.conditions,
    y = b.conditions
  return (
    !!x &&
    !!y &&
    !!a.source &&
    a.profile === b.profile &&
    a.source === b.source &&
    a.role === b.role &&
    x.key === y.key &&
    x.tempo === y.tempo &&
    x.a4 === y.a4 &&
    x.device === y.device &&
    x.gate === y.gate &&
    x.latency === y.latency &&
    x.checked === y.checked &&
    !!x.mixed === !!y.mixed &&
    x.freeTime === y.freeTime &&
    x.intent === y.intent &&
    x.guide === y.guide &&
    x.backing === y.backing &&
    x.plan === y.plan &&
    x.support === y.support &&
    x.aid === y.aid &&
    JSON.stringify(x.speech) === JSON.stringify(y.speech) &&
    x.instruction === y.instruction &&
    x.part === y.part &&
    x.layer === y.layer &&
    x.mixLevel === y.mixLevel &&
    x.bpm === y.bpm &&
    a.offset === b.offset &&
    x.range.every((t, i) => Math.abs(t - y.range[i]) < 0.05) &&
    JSON.stringify(a.edits?.filter((x) => !['보류', '확인'].includes(x.action)) ?? []) ===
      JSON.stringify(b.edits?.filter((x) => !['보류', '확인'].includes(x.action)) ?? [])
  )
}
export function routine(b: Book) {
  const warm = Math.max(1, Math.round(b.minutes * 0.2)),
    apply = Math.max(1, Math.round(b.minutes * 0.3))
  const rows = [
    { minutes: warm, name: '가볍게 연결', drill: 0 },
    { minutes: b.minutes - warm - apply, name: '집중 훈련', drill: b.focus },
    { minutes: apply, name: '곡에서 다시 부르기', drill: -1 },
  ]
  return b.order.map((i) => rows[i])
}
export const genres: Record<string, string[]> = {
  팝: ['가사 강세', '그루브', '마이크 거리', '후렴의 감정 변화'],
  뮤지컬: ['대사와 노래 연결', '딕션', '시선', '장면의 의도'],
  합창: ['모음 통일', '화음 균형', '진입', '끝 자음'],
  '클래식·외국어': ['모음 연결', '말의 강세', '끝 자음', '원문과 의미 전달'],
  '오디션·라이브': ['첫 음 진입', '객석으로 가사 전달', '마이크 운용', '끝 여운과 완주'],
  발성: ['음 중심', '연결', '끝음', '강약 윤곽'],
  재즈: ['코드 대응', '뒷박', '스캣 변주', '프레이징'],
  'R&B': ['리프의 분절', '모음 연결', '강세 이동', '즉흥 변형'],
}
export const coaching = [
  '이웃한 두 음의 경계를 듣고 모음 하나로 연결한 뒤 가사를 붙이세요.',
  '올라갈 때와 내려올 때의 같은 음을 비교하고 마지막 세 음만 다시 부르세요.',
  '도착음을 먼저 길게 듣고 시작음과 한 쌍으로 천천히 연결하세요.',
  '가운데와 끝의 음높이를 비교하고, 길이를 줄여 고르게 마무리하세요.',
  '처음과 끝의 크기를 비교하고 작은 변화로 다시 시작하세요.',
  '곧은 소리와 진동이 시작되는 지점을 번갈아 듣고 같은 구절에 적용하세요.',
  '이웃한 반음 둘을 먼저 구별하고 한 음씩 추가하세요.',
  '아·이·우를 같은 음으로 바꿔 부르며 전환 직전과 직후를 들어 보세요.',
]
