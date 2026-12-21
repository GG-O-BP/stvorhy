import { markVibrato, supportedLines } from './audio/stars.ts'
import { desktopJob } from './audio/desktop.ts'
import { sameRender, type BackingSettings } from './audio/backing.ts'
import { importSong, pendingSong, type ImportedSong } from './audio/importSong.ts'
import { serviceJob } from './audio/taskWorker.ts'
import { notice, ui, type Notice } from './i18n/index.ts'
import { drillIndex } from './audio/exercises.ts'
import { Conductor } from './coach/follow.ts'
import { evaluate } from './coach/performance.ts'
import {
  at,
  clamp,
  pitchFromFrames,
  SR,
  type Segment,
  type Song,
  type Track,
  type Example,
  type LyricLanguage,
  type ImportMode,
} from './audio/core.ts'
import {
  adjustBacking,
  captureReference,
  alignDiction,
  analyze,
  decode,
  mono,
  readYoutube,
  recognizeLyrics,
  type AudioSource,
  type Download,
  type Status,
} from './audio/io.ts'
import { captureBuffer, finishCapture, growCapture, LiveAnalysis } from './audio/live.ts'
import { androidApp, AndroidInput, watchNativeAudio } from './audio/android.ts'
import { Processing, waitUntilVisible } from './audio/processing.ts'
import { watchAudioPorts } from './audio/routes.ts'
import { mix, wave } from './audio/mix.ts'
import { compactPitchQuery, type Layout } from './charts/layout.ts'
import { openRange } from './charts/pitchRange.ts'
import type { PitchBands } from './charts/pitch.ts'
import { recordMovies } from './charts/recording.ts'
import { readSong, removeSong, saveSong, songDuration, type Original, type SongInfo } from './library.ts'
import { list, read, putAsset, persist, annotate, remove, type Note, type Summary } from './history.ts'

import { retainSubmissions } from './coach/submissions.ts'
import { Session } from './coach/session.ts'
import { comparison, corrected, type Edit } from './coach/analysis.ts'
export type Modal =
  | 'coach'
  | 'import'
  | 'lyrics'
  | 'library'
  | 'training'
  | 'records'
  | 'settings'
  | 'mixer'
  | 'loop'
  | 'notes'
  | 'export'
  | 'help'
  | 'profiles'
  | 'tempo'
  | null
type Audition = 'filter' | 'model' | 'reference' | 'student' | 'original' | 'bed'
type Mode = 'play' | 'listen' | 'record'
type Mix = 'guide' | 'backing' | 'student'
function preference<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
function emptyPractice(): Song {
  return { uid: crypto.randomUUID(), kind: '자유 연습', name: '자유 연습', duration: 0 }
}
const defaults = {
  technicalCsv: false,
  a4: 440,
  gate: -55,
  latency: 0,
  checked: false,
  device: '',
  profile: '내 연습',
  profiles: ['내 연습'],
  metronome: false,
  bpm: 84,
  count: 0,
  stayAwake: true,
  pitchFocus: false,
}
export class Studio {
  revision = 0
  // A transport tick only moves the clock and updates live measurements.
  // Other changes must also refresh controls, titles and navigation.
  stateRevision = 0
  listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  emit = () => {
    this.stateRevision++
    this.publish()
  }
  private publish() {
    this.revision++
    for (const fn of this.listeners) fn()
  }
  modal: Modal = null
  parentMenu: Modal = null
  song = emptyPractice()
  raw?: Original
  library?: { id: string; state: 'saving' | 'saved' | 'failed' }
  mode?: Mode
  audition?: Audition
  filtered?: { samples: Float32Array; range: Segment }
  time = 0
  zoom = window.innerWidth < 600 ? 7 : 14
  lensOpen = false
  // View adjustments do not change the saved pitch window, audio or export.
  pitchViewport?: Segment | 'full'
  displayedRange: Segment = openRange
  pitchVolume?: boolean
  pitchDeviation = true
  bandFractions: PitchBands = {}
  showLyrics = true
  pitchGuide = true
  pitchVoice = true
  layout: Layout = 'pitch'
  waveDecibels = true
  // A stored manual offset survives a reload. Verification belongs to this
  // session, since hardware could have changed while the app was closed.
  prefs: typeof defaults = { ...defaults, ...preference('studio-v1', defaults), checked: false }
  focus = this.prefs.pitchFocus && matchMedia(compactPitchQuery).matches
  timingHint = this.prefs.latency ? '저장한 보정값입니다. 현재 연결에서 다시 확인하세요.' : ''
  private refreshPorts?: () => Promise<void>
  mix: Record<Mix, number> = { guide: 0, backing: 0.85, student: 1 }
  comparison?: Track
  loop?: Segment
  activeLoop = false
  baseTempo = 1
  baseKey = 0
  baseBackingKey = 0
  coach = new Session(this)
  private requestId = 0
  private captured?: Summary['conditions']
  private link?: Summary['link']
  private role?: Summary['role']
  tempo = 1
  key = 0
  backingKey = 0
  offset = 0
  viewStart?: number
  stage?: Status
  abort?: AbortController
  processing?: Processing
  private returnNotice: Notice = ''
  toast: Notice = ''
  timeout = 0
  records: Summary[] = []
  current?: Summary
  notes: Note[] = []
  goal = ''
  examples = preference<Record<string, Example[]>>('examples', {})
  waiting = false
  countIn = 0
  ctx?: AudioContext
  stream?: MediaStream
  private androidInput?: AndroidInput
  source?: MediaStreamAudioSourceNode
  input?: AudioWorkletNode | ScriptProcessorNode
  workletLoaded = false
  live?: LiveAnalysis
  anchor = 0
  start = 0
  end = 0
  private hold = false
  conducting?: Conductor
  conduct(rate = 1, replay?: import('./coach/follow.ts').Direction[]) {
    if (this.liveOn || this.coach.run || this.stage || this.waiting) return
    this.stop()
    const range = this.coach.range
    this.time = range[0]
    this.conducting = new Conductor(this.song, this.offset, range)
    this.conducting.rate = clamp(rate, 0.55, 1.4)
    this.conducting.replay = replay
    if (this.song.guide && !this.mix.guide && !this.song.backing && !this.song.student) this.mix.guide = 0.7
    void this.begin('play')
  }
  nextClick = 0
  outputDelay = 0
  inputDelay = 0
  private tailDeadline?: number
  lastSample = 0
  head = 0
  sources: AudioBufferSourceNode[] = []
  private scheduled = new Map<Float32Array, { from: number; buffer: AudioBuffer }>()
  private clicks = new Set<OscillatorNode>()
  gains: Partial<Record<Mix, GainNode>> = {}
  wake?: WakeLockSentinel
  private timer = 0
  constructor() {
    void this.sync()
    if (androidApp) {
      void watchNativeAudio(this.routeChanged).catch(() => {
        this.timingHint = '장치 변경을 감지할 수 없습니다. 연결을 바꾼 뒤 다시 측정하세요.'
      })
      // A completed import may outlive the WebView. Restore the committed library
      // entry once, with the normal profile check, without re-running any models.
      const id = preference<string>(pendingSong, '')
      if (id) void this.loadSong(id).finally(() => localStorage.removeItem(pendingSong))
    } else this.refreshPorts = watchAudioPorts(this.routeChanged)
    window.addEventListener('pagehide', () => {
      this.stop()
      void this.ctx?.suspend()
    })
    document.addEventListener('visibilitychange', () => {
      // Android also hides the WebView while asking for microphone permission.
      if (document.hidden && this.liveOn && this.androidInput) this.stop()
      if (document.visibilityState === 'visible') {
        if (this.mode) void this.lock()
        if (androidApp && this.library?.id === preference<string>(pendingSong, ''))
          localStorage.removeItem(pendingSong)
        if (this.returnNotice) {
          this.notify(this.returnNotice)
          this.returnNotice = ''
        }
      }
    })
  }
  async lock() {
    if (this.prefs.stayAwake && !this.wake && this.mode)
      try {
        this.wake = await navigator.wakeLock?.request('screen')
        this.wake?.addEventListener('release', () => {
          this.wake = undefined
        })
      } catch {}
  }
  async sync() {
    try {
      this.records = await list()
      this.emit()
    } catch {
      this.notify('이 환경에서 로컬 저장소에 접근할 수 없습니다.')
    }
  }
  open = (m: Modal) => {
    if (this.modal === 'mixer' && !this.stage && this.library && m !== 'mixer') void this.keepSong()
    this.parentMenu =
      (this.modal === 'library' && (m === 'profiles' || m === 'import')) ||
      (this.modal === 'records' && m === 'profiles')
        ? this.modal
        : null
    if (this.modal === 'coach' && m !== 'coach') {
      this.coach.stopTone?.()
      this.coach.stopTone = undefined
    }
    this.modal = m
    this.emit()
  }
  notify = (message: Notice) => {
    if (document.hidden && this.stage) {
      this.returnNotice = message
      return
    }
    this.toast = message
    this.emit()
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(() => {
      this.toast = ''
      this.emit()
    }, 4600)
  }
  error = (err: unknown) => this.notify(err instanceof Error ? err.message : String(err))
  private routeChanged = () => {
    window.dispatchEvent(new Event('studio-audiochange'))
    if (!this.prefs.checked && !this.prefs.latency && !this.coach.calibration && !this.coach.run?.check)
      return
    // Do not move the transport or rewrite the conditions of a previous take.
    if (this.liveOn && this.captured) this.captured.checked = false
    if (this.coach.run?.check) this.coach.run.check.changed = true
    this.set({ latency: 0 })
    this.timingHint = '오디오 연결이 바뀌어 보정을 해제했습니다. 지연을 다시 확인하세요.'
    this.notify(this.timingHint)
  }
  set(p: Partial<typeof defaults>) {
    if (p.profile && p.profile !== this.prefs.profile) this.coach.switchProfile(p.profile)
    if (p.device !== undefined && p.device !== this.prefs.device) {
      this.timingHint = '마이크를 바꿨습니다. 새 입력에서 지연을 확인하세요.'
      p = { ...p, latency: 0, checked: false }
    }
    if (p.latency !== undefined) {
      if (!p.checked) this.coach.calibration = undefined
      p = { checked: false, ...p }
      if (p.device === undefined) this.timingHint = ''
    }
    if (p.checked) this.timingHint = ''
    this.prefs = { ...this.prefs, ...p }
    try {
      localStorage.setItem('studio-v1', JSON.stringify(this.prefs))
    } catch {
      this.notify('저장 공간이 부족해 이번 실행에만 설정을 적용합니다.')
    }
    this.emit()
  }
  get profileExamples() {
    return this.examples[this.prefs.profile] ?? []
  }
  setExamples(list: Example[]) {
    this.examples = { ...this.examples, [this.prefs.profile]: list }
    localStorage.setItem('examples', JSON.stringify(this.examples))
    this.emit()
  }
  get conditions() {
    return this.current?.conditions ?? this.captured
  }
  private importedConditions(track: Track): NonNullable<Summary['conditions']> {
    return {
      key: this.coach.key,
      backingKey: this.coach.backingKey,
      tempo: this.coach.tempo,
      gate: this.prefs.gate,
      latency: 0,
      device: 'file',
      a4: this.prefs.a4,
      bpm: this.prefs.bpm,
      checked: false,
      mixed: !!this.coach.book.mixed,
      part: this.coach.book.part,
      range: [track.start, track.start + track.samples.length / SR],
      guide: 0,
      backing: 0,
      freeTime: this.coach.book.freeTime,
      intent: this.coach.book.intent,
    }
  }
  get liveOn() {
    return this.mode === 'listen' || this.mode === 'record'
  }
  get guide() {
    return at(this.song.guide?.frames, this.time)
  }
  get student() {
    return this.liveOn ? this.song.student?.frames.at(-1) : at(this.song.student?.frames, this.time)
  }
  get frame() {
    return this.student ?? (this.liveOn ? undefined : this.guide)
  }
  get demo() {
    return this.song.kind === '예시' && !this.liveOn && !this.current
  }
  get free() {
    return this.song.kind === '자유 연습' && !this.song.guide
  }
  get duration() {
    return this.free ? Math.max(0.1, this.song.duration, this.time) : this.song.duration
  }
  get shown() {
    return this.profileExamples
  }
  get bounds(): Segment {
    const width = Math.min(
      this.zoom,
      Math.max(this.duration, this.free && (!this.current || this.liveOn) ? this.zoom : 1),
    )
    const left = clamp(
      this.viewStart ?? this.time - width * (this.liveOn ? 0.65 : 0.5),
      0,
      Math.max(0, this.duration - width),
    )
    return [left, left + width]
  }
  get hasAudio() {
    return !!(this.song.guide || this.song.backing || this.song.student)
  }
  reset(song: Song = emptyPractice()) {
    this.stop()
    this.current = undefined
    this.notes = []
    this.goal = ''
    this.comparison = undefined
    this.activeLoop = false
    this.loop = undefined
    this.tempo = 1
    this.key = 0
    this.backingKey = 0
    this.offset = 0
    this.viewStart = undefined
    this.captured = undefined
    this.link = undefined
    this.role = undefined
    this.coach.reset()
    this.baseKey = 0
    this.baseBackingKey = 0
    this.baseTempo = 1
    song.uid ??= crypto.randomUUID()
    this.song = song
    this.library = undefined
    this.showLyrics = true
    this.pitchGuide = this.pitchVoice = true
    this.pitchViewport = undefined
    this.time = 0
    this.zoom =
      this.coach.book.sweep ??
      (song.lyrics ? (window.innerWidth < 600 ? 4 : 8) : window.innerWidth < 600 ? 7 : 14)
    this.raw = undefined
    this.mix = { guide: song.guide ? (song.student ? 0 : 0.65) : 0, backing: 0.85, student: 1 }
    this.open(null)
  }
  async task(
    job: (signal: AbortSignal) => Promise<void>,
    stage: string,
    options: { advance?: boolean; downloading?: boolean; foregroundOnly?: boolean } = {},
  ) {
    if (this.stage || this.waiting) return
    if (!options.advance) this.stop()
    const controller = (this.abort = new AbortController())
    const background = (this.processing =
      androidApp && !options.foregroundOnly ? new Processing(controller, this.emit, this.notify) : undefined)
    const previous = this.library
    let failed = false
    this.stage = { stage, progress: 0 }
    // Keep file inputs and export choices on retry or cancellation.
    const form = this.modal === 'import' || this.modal === 'export' || this.modal === 'mixer'
    if (form) this.emit()
    else this.open(null)
    try {
      if (background) await background.begin(stage, !!options.downloading)
      controller.signal.throwIfAborted()
      await job(controller.signal)
      if (controller.signal.aborted) return
      if (form) this.open(null)
      if (this.library !== previous && this.library?.state === 'failed') failed = true
      if (
        document.hidden &&
        this.library !== previous &&
        this.library?.state === 'saved' &&
        !this.song.student
      ) {
        if (androidApp) {
          try {
            localStorage.setItem(pendingSong, JSON.stringify(this.library.id))
          } catch {
            /* Already in IndexedDB. */
          }
        }
        this.returnNotice ||= '완료한 곡을 연습실에 적용했습니다.'
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        failed = true
        controller.abort()
        this.error(e)
      }
    } finally {
      if (background) await background.finish(failed ? 'error' : controller.signal.aborted ? '' : 'done')
      this.processing = undefined
      this.stage = undefined
      this.abort = undefined
      this.emit()
    }
  }
  async prepareDownload(signal: AbortSignal) {
    if (!this.processing) return
    this.progress({ stage: '저장 위치 선택', progress: 1 })
    await this.processing.finish('save')
    await waitUntilVisible(signal)
    signal.throwIfAborted()
  }
  progress = (status: Status) => {
    if (this.abort?.signal.aborted) return
    this.processing?.update(
      status,
      this.library?.state !== 'saving' && status.stage !== '곡 보관함에 저장 중',
    )
    this.stage = status
    this.emit()
  }
  async load(source: AudioSource, mode: ImportMode, bed?: AudioSource, language?: LyricLanguage) {
    const file = source instanceof File ? source : undefined
    await this.task(
      async (signal) => {
        const downloads: (Download & { name: string })[] = []
        const fetchTrack = async (input: AudioSource, name: string) => {
          if (input instanceof File) {
            const title = input.name.replace(/\.[^.]+$/, '').trim() || input.name.trim() || '내 파일'
            return { data: input, title }
          }
          const item = { name, stage: '연결 중', percent: 0 }
          downloads.push(item)
          const update = (state: Download) => {
            if (signal.aborted) return
            Object.assign(item, state)
            this.progress({ stage: 'YouTube 오디오 가져오기', progress: 0, downloads })
          }
          update(item)
          try {
            const { data, title } = await readYoutube(input.videoId, signal, update)
            update({ stage: '완료', percent: 100 })
            return { data, title: title.trim().replace(/[\r\n]+/g, ' ') || 'YouTube · ' + input.videoId }
          } catch (e) {
            throw Error(name + ' · ' + (e instanceof Error ? e.message : String(e)))
          }
        }
        const [{ data, title }, bedTrack] = await Promise.all([
          fetchTrack(source, mode === 'bed' ? '반주' : mode === 'student' ? '수강생' : '원곡'),
          bed && fetchTrack(bed, '반주'),
        ])
        signal.throwIfAborted()
        this.progress({ stage: '오디오 디코딩', progress: 0 })
        if (mode === 'bed') {
          const backing = await mono(data, signal)
          if (signal.aborted) return
          const bedName = file?.name || title
          if (this.song.guide && !this.demo) {
            const reference =
              this.song.separated && this.song.backing
                ? await captureReference(this.raw?.backing ?? this.song.backing, signal, this.progress)
                : this.song.reference
            const adjusted =
              this.tempo !== 1 || this.key !== 0
                ? await adjustBacking(backing, this.tempo, this.key, signal, this.progress)
                : undefined
            signal.throwIfAborted()
            this.song.reference = reference
            this.coach.structure = undefined
            this.song.backing = adjusted?.backing ?? backing
            this.song.bedName = bedName
            this.song.separated = false
            // A correction for the previous file does not belong to a new backing.
            this.backingKey = this.key
            this.baseBackingKey = this.baseKey
            this.raw = adjusted ? { guide: this.raw?.guide ?? this.song.guide.samples, backing } : undefined
            this.offset = 0
          } else
            this.reset({
              name: title,
              kind: '반주',
              duration: backing.length / SR,
              backing,
              bedName,
            })
          await this.keepSong(true)
          return
        }
        if (mode === 'student') {
          const { left, right } = await decode(data, signal)
          const result = await analyze(left, right, mode, this.prefs.gate, signal, this.progress, this.notify)
          const track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
          this.song.student = track
          this.role = '수강생'
          this.captured = this.importedConditions(track)
          this.link = undefined
          this.current = undefined
          this.time = 0
          this.mix.guide = 0
          this.comparison = undefined
          this.viewStart = undefined
          this.activeLoop = false
          this.loop = undefined
          if (this.song.kind === '예시') this.song.kind = '트레이닝'
          this.song.duration = Math.max(this.song.duration, track.samples.length / SR)
          this.notify('수강생 음성을 비교 트랙에 추가했습니다.')
          return
        }
        const request = {
          data,
          title,
          bed: bedTrack,
          mode,
          language,
          gate: this.prefs.gate,
          profile: this.prefs.profile,
        }
        const transfer = [data, bedTrack?.data].filter((v): v is ArrayBuffer => v instanceof ArrayBuffer)
        const { song, library, warning } = await (serviceJob<ImportedSong>(
          signal,
          'import',
          request,
          this.progress,
          transfer,
        ) ?? importSong(request, signal, this.progress))
        signal.throwIfAborted()
        this.reset(song)
        if (song.backing) {
          this.mix.guide = 0
          if (!warning) this.notify('반주만 재생합니다. 믹서에서 가이드를 켤 수 있어요.')
        }
        if (warning) this.notify(warning)
        if (library) {
          this.library = library
          if (!document.hidden && preference(pendingSong, '') === library.id)
            localStorage.removeItem(pendingSong)
        } else await this.keepSong(true)
      },
      file ? '파일 읽기' : mode === 'bed' ? 'YouTube 반주 가져오기' : 'YouTube 오디오 가져오기',
      { downloading: !file || (!!bed && !(bed instanceof File)) },
    )
  }
  async updateLyrics(lyrics: Song['lyrics']) {
    if (!this.song.lyrics && lyrics) this.zoom = Math.min(this.zoom, window.innerWidth < 600 ? 4 : 8)
    const previous = this.song.lyrics?.cues,
      updated = lyrics?.cues
    if (
      previous &&
      (previous.length !== updated?.length ||
        previous.some((v, i) => v.text !== updated?.[i]?.text || v.t !== updated?.[i]?.t))
    ) {
      if (this.song.student) delete this.song.student.diction
      if (this.song.guide) markVibrato(this.song.guide, [])
      // A neighbouring boundary also limits the alignment window.
      if (lyrics)
        lyrics = {
          ...lyrics,
          cues: lyrics.cues.map((cue, i) =>
            previous[i]?.t === cue.t &&
            previous[i]?.text === cue.text &&
            previous[i + 1]?.t === updated?.[i + 1]?.t
              ? cue
              : { ...cue, alignment: undefined },
          ),
        }
    }
    this.song.lyrics = lyrics
    this.showLyrics = true
    this.open(null)
    if (this.library) await this.keepSong()
    if (this.current) await this.save(true)
  }
  async analyzeVibrato() {
    const { guide, lyrics } = this.song
    if (!guide || !lyrics || this.liveOn) return
    const lines = supportedLines(guide, lyrics.cues)
    if (!lines.length) return
    await this.task(async (signal) => {
      const spans = await desktopJob<number[][]>('stars', guide.samples, signal, lines)
      if (this.song.guide !== guide || this.song.lyrics !== lyrics || signal.aborted) return
      markVibrato(guide, spans)
      if (this.library) await this.keepSong()
      if (this.current) await this.save(true)
    }, 'STARS · 가사와 비브라토 분석')
  }
  async transcribe(language: LyricLanguage) {
    const guide = this.song.guide
    if (!guide || this.liveOn) return
    await this.task(async (signal) => {
      const lyrics = await recognizeLyrics(guide.samples, language, signal, this.progress)
      if (!signal.aborted) await this.updateLyrics(lyrics)
    }, '한글 발음 준비')
  }
  async diction(voice: boolean) {
    const song = this.song,
      track = voice ? song.student : song.guide,
      lyrics = song.lyrics
    if (!track || !lyrics || this.liveOn || (voice && (this.demo || this.conditions?.mixed))) return
    await this.task(async (signal) => {
      const result = await alignDiction(track, lyrics.cues, signal, this.progress)
      if (this.song !== song || song.lyrics !== lyrics || signal.aborted) return
      const count = result.filter(Boolean).length
      if (!count) throw Error('모음의 근거가 부족합니다. 한글 발음 한 음절과 가사 시각을 확인하세요.')
      if (voice) {
        track.diction = result
        if (this.current) await this.save(true)
      } else {
        const cues = lyrics.cues.map((v, i) => ({ ...v, alignment: result[i] ?? undefined }))
        await this.updateLyrics({ ...lyrics, cues })
      }
      this.coach.show(voice ? '복습' : '곡 연습')
      this.notify(notice('모음 {}개 추정 · 직접 입력한 위치는 유지했습니다.', count))
    }, '발음 경계 정렬')
  }
  async reanalyze() {
    const track = this.song.student
    if (!track || this.liveOn) return
    await this.task(async (signal) => {
      const result = await analyze(
        track.samples.slice(),
        undefined,
        'student',
        this.prefs.gate,
        signal,
        this.progress,
        this.notify,
      )
      for (const f of result.frames) f.t += track.start
      track.frames = result.frames
      if (this.current) await this.save(true)
    }, '녹음 정밀 분석')
  }
  get backingSettings() {
    return {
      offset: this.offset,
      rate: this.raw?.rate ?? 1,
      key: this.backingKey,
      cents: this.raw?.cents ?? 0,
    }
  }
  async applyBacking(next: BackingSettings) {
    if (this.stage || this.waiting || this.mode || !this.song.guide || !this.song.backing) return
    const before = this.backingSettings
    if (sameRender(next, before)) {
      this.offset = next.offset
      this.open(null)
      return
    }
    await this.change(this.tempo, this.key, { backingKey: next.key, correction: next })
  }
  async change(
    tempo: number,
    key: number,
    options: { backingKey?: number; advance?: boolean; correction?: BackingSettings } = {},
  ) {
    const guide = this.song.guide
    if (!guide && !this.song.backing) return
    // Recommendations and rehearsal rounds move both tracks by the same interval.
    const backingKey =
      guide && this.song.backing ? (options.backingKey ?? this.backingKey + key - this.key) : key
    if (Math.abs(backingKey) > 12) {
      this.notify('반주 키가 조절 범위(±12반음)를 벗어납니다. 속도와 키에서 두 트랙을 확인하세요.')
      return
    }
    await this.task(
      async (signal) => {
        const raw: Original = this.raw ?? { guide: guide?.samples, backing: this.song.backing }
        const rate = options.correction?.rate ?? raw.rate ?? 1
        const cents = options.correction?.cents ?? raw.cents ?? 0
        const backingTempo = tempo * rate
        const pitchShift = backingKey + cents / 100
        const backingOnly =
          !!guide &&
          tempo === this.tempo &&
          key === this.key &&
          (backingKey !== this.backingKey || !!options.correction)
        const guideOnly = tempo === this.tempo && backingKey === this.backingKey && key !== this.key
        let track = guide,
          backing = this.song.backing
        if (!backingOnly && guide && raw.guide) {
          const pitch = guide.pitch ?? pitchFromFrames(guide.frames, this.tempo, this.key)
          const result = await analyze(
            raw.guide.slice(),
            undefined,
            {
              tempo,
              key,
              backingKey: pitchShift,
              backingTempo,
              bed: guideOnly ? undefined : raw.backing,
              pitch,
            },
            this.prefs.gate,
            signal,
            this.progress,
            this.notify,
          )
          track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
          if (!guideOnly) backing = result.backing
        } else if ((!guide || backingOnly) && raw.backing) {
          backing = (await adjustBacking(raw.backing, backingTempo, pitchShift, signal, this.progress))
            .backing
        } else throw Error('곡의 원본 오디오를 찾을 수 없습니다.')
        signal.throwIfAborted()
        this.coach.structure = undefined
        this.raw =
          tempo === 1 && key === 0 && backingKey === 0 && rate === 1 && !cents
            ? undefined
            : { ...raw, rate, cents }
        if (options.correction) this.offset = options.correction.offset
        this.backingKey = backingKey
        if (backingOnly) {
          // The guide, its alignment and any current take still match the same clock.
          this.song = { ...this.song, backing }
          if (this.library) await this.keepSong(true)
          return
        }
        const factor = this.tempo / tempo
        this.notes = this.notes.map((note) => ({ ...note, t: note.t * factor }))
        this.offset *= factor
        this.song = {
          ...this.song,
          student: undefined,
          follow: this.song.follow && { ...this.song.follow, speed: (this.song.follow.speed ?? 1) / factor },
          lyrics: this.song.lyrics && {
            ...this.song.lyrics,
            cues: this.song.lyrics.cues.map((cue) => ({
              ...cue,
              t: cue.t * factor,
              alignment: undefined,
              coda: cue.coda == null ? undefined : cue.coda * factor,
              consonant: cue.consonant == null ? undefined : cue.consonant * factor,
              vowel: cue.vowel == null ? undefined : cue.vowel * factor,
            })),
          },
          guide: track,
          backing,
          duration: (track?.samples.length ?? backing!.length) / SR,
        }
        this.time = clamp(this.time * factor, 0, this.duration)
        this.tempo = tempo
        this.key = key
        this.current = undefined
        this.captured = undefined
        this.link = undefined
        this.comparison = undefined
        this.coach.referenceId = undefined
        this.coach.layer = undefined
        if (this.loop) this.loop = [this.loop[0] * factor, Math.min(this.duration, this.loop[1] * factor)]
        this.viewStart = undefined
        if (this.library) await this.keepSong(true)
      },
      '재생 준비',
      { advance: options.advance },
    )
  }
  setLoop(pair?: Segment, zoom = false) {
    const play = this.mode === 'play'
    this.stop()
    this.loop = pair
    this.activeLoop = !!pair
    if (pair) {
      this.time = pair[0]
      if (zoom) {
        this.zoom = Math.max(0.1, pair[1] - pair[0])
        this.viewStart = pair[0]
      }
    } else this.viewStart = undefined
    this.open(null)
    if (play) void this.begin('play')
  }
  seek(t: number) {
    if (this.liveOn || !this.hasAudio) return
    const play = this.mode === 'play'
    if (play) this.stop()
    this.time = clamp(t, 0, this.duration)
    if (this.loop && (t < this.loop[0] || t > this.loop[1])) {
      this.activeLoop = false
      this.viewStart = undefined
    }
    this.emit()
    if (play) void this.begin('play')
  }
  gain(id: Mix, n: number) {
    if (this.coach.run?.follow?.silent && (id === 'backing' || id === 'guide')) return
    this.mix[id] = n
    if (this.gains[id]) this.gains[id]!.gain.setTargetAtTime(n, this.ctx!.currentTime, 0.01)
    this.emit()
  }
  play = (mode: Mode = 'play') => {
    if (this.waiting || this.stage) return
    if (this.coach.run) {
      this.stop()
      return
    }
    if (this.mode) {
      const stop = this.mode === mode || mode === 'play' || this.mode === 'record'
      this.stop()
      if (stop) return
    }
    if (mode === 'play' && !this.hasAudio) {
      this.notify('마이크나 녹음 버튼으로 자유 연습을 시작하세요.')
      return
    }
    void this.begin(mode)
  }
  playFiltered(samples: Float32Array, range: Segment) {
    if (this.liveOn || this.waiting || this.stage || this.coach.run) return
    this.stop()
    this.filtered = { samples, range }
    this.time = range[0]
    this.audition = 'filter'
    void this.begin('play')
  }
  auditionTrack(which: Audition) {
    if (this.liveOn || this.waiting || this.stage) return
    const same = this.audition === which
    this.stop()
    if (same) return
    if (this.activeLoop && this.loop) this.time = this.loop[0]
    else if (which === 'student' && this.song.student && !this.student) this.time = this.song.student.start
    this.audition = which
    void this.begin('play')
  }
  async microphone() {
    const ctx = this.ctx!
    if (androidApp) {
      const input = (this.androidInput = new AndroidInput())
      await input.open(ctx, this.prefs.device, this.capture.bind(this), (message) => {
        this.stop()
        if (message) this.notify(message)
      })
      this.live = new LiveAnalysis(this.notify)
      return
    }
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error('마이크를 사용하려면 앱, HTTPS 또는 localhost에서 접속하세요.')
    const deviceId = this.prefs.device ? { exact: this.prefs.device } : undefined
    const stream = (this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId,
        channelCount: { ideal: 1 },
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      },
    }))
    void this.refreshPorts?.()
    const source = (this.source = ctx.createMediaStreamSource(stream))
    stream.getAudioTracks()[0].onended = () => {
      if (stream !== this.stream) return
      this.routeChanged()
      this.stop()
      this.notify('마이크 연결이 종료됐습니다.')
    }
    this.live = new LiveAnalysis(this.notify)
    try {
      if (!this.workletLoaded) {
        await ctx.audioWorklet.addModule('/input.js')
        this.workletLoaded = true
      }
      const input = (this.input = new AudioWorkletNode(ctx, 'vocal-input'))
      input.port.onmessage = ({ data }) => {
        if (this.input === input) this.capture(data.pcm, data.end)
      }
    } catch {
      const input = (this.input = ctx.createScriptProcessor(1024, 1, 1))
      input.onaudioprocess = (e) => {
        if (this.input === input) this.capture(e.inputBuffer.getChannelData(0), ctx.currentTime)
      }
    }
    source.connect(this.input)
    this.input.connect(ctx.destination)
  }
  capture(pcm: Float32Array, end: number, rate = this.ctx!.sampleRate) {
    if (!this.liveOn || !this.song.student) return
    const delay = this.inputDelay
    const t = end - this.anchor - delay
    if (t <= 0 || t - pcm.length / rate >= this.end - this.start) return
    // A moving estimate of outputLatency causes audible gaps at packet boundaries.
    // Freeze it for each transport run and keep the fractional resampling phase.
    const limit = Math.floor((this.end - this.start) * SR)
    const finish = Math.min(Math.ceil(t * SR), limit)
    const start = Math.max(0, Math.ceil((t - pcm.length / rate) * SR))
    const track = this.song.student
    if (finish > track.samples.length) track.samples = growCapture(track.samples, finish, limit)
    for (let i = start; i < finish; i++) {
      const pos = (i / SR - t) * rate + pcm.length - 1
      const j = Math.floor(pos),
        u = pos - j
      track.samples[i] = (1 - u) * (pcm[j] ?? this.lastSample) + u * (pcm[j + 1] ?? this.lastSample)
    }
    this.lastSample = pcm[pcm.length - 1]
    this.head = finish
    this.live!.capture(finish, t + this.start, this.prefs.gate)
  }
  async begin(mode: Mode) {
    if (
      mode === 'record' &&
      this.coach.exhausted &&
      !['강사 시범', '낭독'].includes(this.coach.run?.role ?? '')
    ) {
      this.coach.cancel()
      this.notify('한 번만 확인하는 과제입니다. 과제에서 나오면 별도로 녹음할 수 있습니다.')
      return
    }
    const id = ++this.requestId
    this.coach.stopTone?.()
    this.coach.stopTone = undefined
    if (mode !== 'play') this.toast = ''
    this.waiting = true
    this.emit()
    try {
      if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.ctx.addEventListener('sinkchange', this.routeChanged)
      await this.ctx.resume()
      if (id !== this.requestId) return
      if (mode !== 'play') await this.microphone()
      if (id !== this.requestId) {
        this.stop()
        return
      }
      if (!this.filtered && this.time >= this.duration - 0.03) this.time = 0
      if (this.free && mode !== 'play') {
        this.time = 0
        this.song.duration = 0
        this.loop = undefined
        this.activeLoop = false
      }
      if (
        !this.filtered &&
        this.activeLoop &&
        this.loop &&
        (this.time < this.loop[0] || this.time >= this.loop[1] - 0.015 || mode !== 'play')
      )
        this.time = this.loop[0]
      if (mode !== 'play') {
        if (this.current && this.song.student) {
          this.comparison = this.song.student
          this.coach.referenceId = this.current.id
          this.coach.comparisonName = ['강사 시범', '낭독'].includes(this.current.role ?? '')
            ? this.current.role!
            : '이전 녹음'
        }
        const p = this.prefs,
          c = this.coach
        this.role = c.run?.role ?? '수강생'
        this.link = c.run?.link
        this.captured = {
          part: c.book.part,
          plan: this.song.lyrics?.cues.some((v) => v.breath || v.alternate)
            ? c.planB
              ? 'B'
              : 'A'
            : undefined,
          support: c.run?.echo
            ? '시범 뒤'
            : this.mix.guide || c.layer
              ? '가이드'
              : this.mix.backing && this.song.backing
                ? '반주만'
                : '무반주',
          instruction: c.run?.instruction || c.book.expression || undefined,
          mixed: !!c.book.mixed,
          layer: c.layer && !c.run?.stage ? c.layerName : undefined,
          mixLevel: c.layer && !c.run?.stage ? c.layerGain : undefined,
          tempo: c.tempo,
          key: c.key,
          backingKey: c.backingKey,
          device: p.device,
          gate: p.gate,
          latency: p.latency,
          checked: !!p.checked,
          a4: p.a4,
          speech: c.run?.speech,
          aid:
            c.run?.aid ??
            c.run?.stage ??
            (c.run?.echo
              ? c.run.firstNote && (c.run.rounds === 1 || c.run.round > 1)
                ? '첫 음만'
                : '시범 전체'
              : undefined),
          bpm: p.bpm,
          range: [this.time, this.activeLoop && this.loop ? this.loop[1] : this.duration],
          guide: this.mix.guide,
          backing: this.mix.backing,
          freeTime:
            c.book.freeTime ||
            (this.song.kind === '탄푸라' && !this.song.guide) ||
            this.song.kind === '낭독' ||
            !!this.song.follow ||
            !!c.run?.follow,
          intent: this.song.pulse
            ? '리듬만'
            : this.song.kind === '탄푸라'
              ? '기준음과 프레이즈'
              : (c.run?.intent ?? (this.song.kind === '낭독' ? '낭독 재현' : c.book.intent)),
        }
        if (this.song.kind === '예시') this.song.kind = '트레이닝'
        this.current = undefined
        this.head = 0
        const seconds = this.free || c.run?.follow ? Infinity : this.captured.range[1] - this.time
        this.song.student = { start: this.time, samples: captureBuffer(seconds), frames: [] }
      }
      this.mode = mode
      if (!this.activeLoop) this.viewStart = undefined
      this.schedule(
        mode === 'record' && !this.coach.run?.check && !this.coach.run?.follow?.silent
          ? this.prefs.count ||
              (this.coach.run?.stage === '시창'
                ? 4
                : this.coach.run?.echo || this.coach.book.cueSound
                  ? 2
                  : 0)
          : 0,
      )
      // Android WebView can crash when an active VideoEncoder worker is torn
      // down after a take. Render the requested layouts on export instead.
      if (!androidApp && mode === 'record' && !this.coach.run?.check) recordMovies(this)
      void this.lock()
      this.tick()
    } catch (e) {
      this.stop()
      this.error(
        e instanceof DOMException ? Error(ui('입력 장치나 마이크 권한을 확인하세요.') + ' ' + e.name) : e,
      )
    } finally {
      this.waiting = false
      this.emit()
    }
  }
  skipCount() {
    if (
      !this.ctx ||
      this.mode !== 'record' ||
      !this.countIn ||
      this.waiting ||
      this.ctx.currentTime >= this.anchor ||
      this.head ||
      this.coach.run?.follow
    )
      return
    // The input stays open. Replace the scheduled accompaniment and the live
    // analysis epoch together, before a single sample belongs to the take.
    this.countIn = 0
    this.time = this.start
    this.schedule(0, true)
    this.emit()
  }
  schedule(count: number, skipLead = false) {
    const ctx = this.ctx!
    const previous = this.scheduled
    this.stopSources()
    this.start = this.time
    this.tailDeadline = undefined
    this.outputDelay = ctx.outputLatency || 0
    this.inputDelay = this.outputDelay + this.prefs.latency / 1000
    this.lastSample = 0
    this.end =
      this.free && this.liveOn ? Infinity : this.activeLoop && this.loop ? this.loop[1] : this.duration
    // A rehearsal mark ends the scheduled audio itself, not just the repaint timer.
    this.hold = false
    if (this.filtered) this.end = this.filtered.range[1]
    if (!this.liveOn && !this.audition && !this.coach.run && !this.coach.recital) {
      for (const item of this.coach.book.holds) {
        const t = item.t / this.coach.tempo
        if (item.source === this.song.uid && t > this.start + 0.02 && t < this.end - 0.02) {
          this.end = t
          this.hold = true
        }
      }
    }
    this.nextClick = ctx.currentTime + 0.035
    const lead =
      !skipLead && this.mode === 'record' && this.song.backing
        ? Math.min(this.start, ((this.coach.run?.preRoll ?? 0) * 60) / this.prefs.bpm)
        : 0
    this.anchor = this.nextClick + Math.max(lead, (count * 60) / this.prefs.bpm)
    if (lead) this.nextClick = this.anchor - (count * 60) / this.prefs.bpm
    if (this.liveOn) this.live!.start(this.song.student!, this.anchor)
    if (this.conducting) {
      this.end = Math.min(this.conducting.end, this.end)
      const { rate, replay } = this.conducting
      this.conducting = new Conductor(this.song, this.offset, [this.start, this.end])
      this.conducting.rate = rate
      this.conducting.replay = replay
    }
    if (this.coach.run?.follow || this.conducting) {
      for (const { key } of (this.conducting ?? this.coach.run!.follow!).channels) {
        const gain = ctx.createGain()
        gain.gain.value = this.conducting?.replay && key === 'guide' ? 1 : this.mix[key]
        gain.connect(ctx.destination)
        this.gains[key] = gain
      }
      return
    }
    const add = (data: Float32Array | undefined, name: Mix, start = 0, volume = this.mix[name]) => {
      if (!data) return
      const prefix = name === 'backing' ? lead : 0
      const pos = this.start - prefix - start
      if (pos >= data.length / SR || start >= this.end) return
      const gain = ctx.createGain()
      gain.gain.value = volume
      gain.connect(ctx.destination)
      if (!this.audition) this.gains[name] = gain
      const s = ctx.createBufferSource()
      const from = Math.max(0, Math.floor(pos * SR))
      const to = Math.min(data.length, Math.ceil((this.end - start) * SR))
      if (to <= from) return
      // Sources are single-use. The same immutable sample range can play
      // through a fresh source on the next loop or when skipping a count-in.
      const old = previous.get(data)
      if (old && old.from === from && old.buffer.length === to - from) s.buffer = old.buffer
      else {
        s.buffer = ctx.createBuffer(1, to - from, SR)
        s.buffer.getChannelData(0).set(data.subarray(from, to))
      }
      this.scheduled.set(data, { from, buffer: s.buffer })
      s.connect(gain)
      const when = this.anchor - prefix + Math.max(0, -pos)
      s.start(when)
      if (Number.isFinite(this.end)) s.stop(this.anchor + this.end - this.start)
      this.sources.push(s)
    }
    if (this.audition) {
      if (this.filtered) {
        add(this.filtered.samples, 'student', this.filtered.range[0], 1)
        return
      }
      const track = this.comparison ?? this.song.guide
      if (this.audition === 'model') {
        const demo = this.coach.run?.model ?? this.song.guide
        if (this.coach.run?.firstNote && (this.coach.run.round > 1 || this.coach.run.rounds === 1)) {
          const f = demo?.frames.find((x) => x.hz > 0 && x.t >= this.start && x.t < this.end)
          if (f) {
            const after = demo?.frames.find(
              (x) => x.t > f.t + 0.06 && (!x.hz || Math.abs(Math.log2(x.hz / f.hz)) > 0.065),
            )
            this.end = Math.min(this.end, after?.t ?? Infinity, f.t + 0.85)
          }
        }
        add(demo?.samples, 'guide', demo?.start, 1)
      }
      if (this.audition === 'reference') add(track?.samples, 'guide', track?.start, 1)
      if (this.audition === 'student') add(this.song.student?.samples, 'student', this.song.student?.start, 1)
      if (this.audition === 'original') {
        add(this.song.guide?.samples, 'guide', this.song.guide?.start, 1)
        add(this.song.backing, 'backing', 0, 1)
      }
      if (this.audition === 'bed') add(this.song.backing, 'backing', this.offset, 1)
      return
    }
    add(this.song.guide?.samples, 'guide', this.song.guide?.start)
    add(this.song.backing, 'backing', this.offset)
    if (this.coach.layer && !this.coach.run?.stage)
      add(this.coach.layer.samples, 'student', this.coach.layer.start, this.coach.layerGain)
    if (!this.liveOn) add(this.song.student?.samples, 'student', this.song.student?.start)
  }
  tick = () => {
    if (!this.mode) return
    const ctx = this.ctx!,
      now = ctx.currentTime
    this.countIn = Math.max(0, Math.ceil(((this.anchor - now - 0.04) * this.prefs.bpm) / 60))
    this.time = this.start + Math.max(0, now - this.anchor - this.outputDelay)
    const follow = this.coach.run?.follow
    const stream = this.conducting ?? follow
    if (stream && !follow?.finished) {
      this.conducting?.steer(this.mix.guide)
      const from = stream.render(now - this.anchor + (this.conducting ? 0.115 : 0.18))
      const to = this.conducting ? stream.head : Math.min(stream.head, Math.round(this.duration * SR))
      if (this.conducting) this.time = this.conducting.at(now - this.anchor - this.outputDelay)
      else this.end = this.duration
      for (const { key, output } of stream.channels) {
        if (to <= from) continue
        const src = ctx.createBufferSource()
        src.buffer = ctx.createBuffer(1, to - from, SR)
        src.buffer
          .getChannelData(0)
          .set(this.conducting ? output.subarray(0, to - from) : output.subarray(from, to))
        src.connect(this.gains[key]!)
        const when = this.anchor + from / SR,
          skipped = Math.max(0, ctx.currentTime - when)
        if (skipped >= src.buffer.duration) {
          src.disconnect()
          continue
        }
        src.onended = () => {
          src.disconnect()
          const i = this.sources.indexOf(src)
          if (i >= 0) this.sources.splice(i, 1)
        }
        src.start(when + skipped, skipped)
        this.sources.push(src)
      }
    }
    // Output and input have different clocks. At a natural punch-out the
    // last 1024-sample message can still be in the worklet or on the main
    // queue. Keep only samples inside the original interval (see capture).
    // Manual stop never waits. A stalled input must not trap the transport.
    if (
      this.time >= this.end &&
      this.mode === 'record' &&
      !follow &&
      !this.coach.run?.check &&
      this.head < Math.floor((this.end - this.start) * SR)
    ) {
      this.time = this.end
      this.tailDeadline ??= performance.now() + 180 + Math.max(0, this.inputDelay - this.outputDelay) * 1000
      if (performance.now() < this.tailDeadline) {
        this.timer = window.setTimeout(this.tick, 10)
        return
      }
    }
    while (this.nextClick < now + 0.1) {
      if (
        this.nextClick < this.anchor - 0.001 ||
        (this.prefs.metronome &&
          !this.conducting &&
          !this.coach.recital &&
          !this.song.pulse &&
          this.song.kind !== '탄푸라' &&
          !follow &&
          !this.song.follow &&
          !this.filtered &&
          !this.coach.run?.check &&
          !this.coach.run?.stage)
      ) {
        const osc = ctx.createOscillator(),
          gain = ctx.createGain()
        osc.frequency.value = 970
        osc.connect(gain)
        gain.connect(ctx.destination)
        gain.gain.setValueAtTime(0.14, this.nextClick)
        gain.gain.exponentialRampToValueAtTime(0.001, this.nextClick + 0.055)
        this.clicks.add(osc)
        osc.onended = () => this.clicks.delete(osc)
        osc.start(this.nextClick)
        osc.stop(this.nextClick + 0.06)
      }
      this.nextClick += 60 / this.prefs.bpm
    }
    if (this.time >= this.end) {
      this.time = this.end
      if (this.hold) {
        this.stop()
        this.notify('대기 지점 · 재생을 누르면 이어 갑니다.')
        return
      }
      if (
        this.loop &&
        this.activeLoop &&
        this.mode !== 'record' &&
        !this.coach.run &&
        !this.filtered &&
        !this.coach.recital
      ) {
        this.time = this.loop[0]
        if (this.liveOn) {
          this.head = 0
          this.song.student!.start = this.time
          this.song.student!.frames = []
          this.song.student!.samples.fill(0)
        }
        this.schedule(0)
      } else {
        this.stop(true)
        return
      }
    }
    this.publish()
    this.timer = window.setTimeout(this.tick, 28)
  }
  stopSources() {
    this.scheduled = new Map()
    for (const osc of this.clicks) {
      osc.stop()
      osc.disconnect()
    }
    this.clicks.clear()
    for (const s of this.sources) {
      try {
        s.stop()
        s.disconnect()
      } catch {}
    }
    this.sources = []
    this.gains = {}
  }
  stop(natural = false) {
    const calibration = this.coach.run?.check
    const follow = this.coach.run?.follow
    ++this.requestId
    if (!natural) this.coach.cancel()
    let saved: Promise<boolean> | undefined
    clearTimeout(this.timer)
    const recording = this.mode === 'record',
      wasLive = this.liveOn
    this.mode = undefined
    this.audition = undefined
    this.filtered = undefined
    const ride = this.conducting
    if (ride && !ride.replay && ride.commands.length && ride.end - ride.path[0] >= 0.2) {
      this.coach.direction = {
        ...this.coach.setting,
        range: [ride.path[0], ride.end],
        commands: ride.take(),
        label: '지휘',
        id: crypto.randomUUID(),
        lead: 0,
        tail: 0,
      }
    }
    this.conducting = undefined
    this.countIn = 0
    this.stopSources()
    this.source?.disconnect()
    this.input?.disconnect()
    this.input = undefined
    this.source = undefined
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = undefined
    this.androidInput?.close()
    this.androidInput = undefined
    if (androidApp && this.ctx?.state === 'running') void this.ctx.suspend()
    this.live?.terminate()
    this.live = undefined
    if (this.wake) {
      void this.wake.release()
      this.wake = undefined
    }
    if (calibration) {
      const tr = this.song.student
      if (tr) tr.samples = finishCapture(tr.samples, this.head)
      this.coach.measured(natural ? tr : undefined)
      return
    }
    if (follow) {
      if (!wasLive || this.head < SR * 0.2) {
        this.coach.cancel()
        this.coach.before?.()
        return
      }
      follow.seal(natural ? this.duration : this.head / SR)
    }
    if (wasLive && this.song.student) {
      const tr = this.song.student
      tr.samples = finishCapture(tr.samples, this.head)
      if (this.free) this.song.duration = tr.samples.length / SR
      if (this.head < SR * 0.2) {
        this.song.student = undefined
        this.notify('녹음된 소리가 너무 짧습니다.')
      } else if (recording) {
        this.time = tr.start
        saved = this.save()
      }
    }
    if (natural) void this.coach.advance(saved)
    this.emit()
  }
  get canSaveSong() {
    return !this.demo && !!(this.song.guide || this.song.backing)
  }
  async keepSong(audio = false) {
    if (!this.canSaveSong) return
    const previous = this.library
    const entry = { id: previous?.id ?? crypto.randomUUID(), state: 'saving' } as const
    this.library = entry
    if (this.stage) this.progress({ stage: '곡 보관함에 저장 중', progress: 0 })
    else this.emit()
    try {
      const song = this.song
      await saveSong(
        {
          id: entry.id,
          profile: this.prefs.profile,
          updated: Date.now(),
          catalog: song.catalog,
          uid: song.uid,
          name: song.name,
          kind: song.kind,
          duration: songDuration(song),
          hasGuide: !!song.guide,
          hasBacking: !!song.backing,
          bedName: song.bedName,
          separated: song.separated,
          lyrics: song.lyrics,
          sheet: song.sheet,
          pulse: song.pulse,
          groove: song.groove,
          follow: song.follow,
          mix: { guide: this.mix.guide, backing: this.mix.backing },
          offset: this.offset,
          tempo: this.tempo,
          key: this.key,
          backingKey: this.backingKey,
        },
        audio || previous?.state !== 'saved' ? song : undefined,
        this.raw,
      )
      if (this.library === entry) {
        this.library = { id: entry.id, state: 'saved' }
        this.emit()
      }
    } catch {
      if (this.library === entry) {
        this.library = { id: entry.id, state: 'failed' }
        this.notify('곡을 저장하지 못했습니다. 저장 공간과 권한을 확인한 뒤 곡 보관함에서 다시 저장하세요.')
      }
    }
  }
  async loadSong(id: string) {
    await this.task(
      async (signal) => {
        const { info, song, original } = await readSong(id)
        if (signal.aborted || info.profile !== this.prefs.profile) return
        this.reset(song)
        this.library = { id, state: 'saved' }
        this.raw = original
        Object.assign(this.mix, info.mix)
        this.offset = info.offset
        this.tempo = info.tempo
        this.key = info.key
        this.backingKey = info.backingKey ?? info.key
      },
      '저장한 곡 열기',
      { foregroundOnly: true },
    )
  }
  async renameSong(info: SongInfo, name: string, catalog = info.catalog) {
    await saveSong({ ...info, name, catalog, updated: Date.now() })
    if (this.library?.id === info.id) {
      this.song.name = name
      this.song.catalog = catalog
    }
    this.emit()
  }
  async deleteSong(id: string) {
    await removeSong(id)
    if (this.library?.id === id) this.library = undefined
    this.emit()
  }
  async save(update = false) {
    const track = this.song.student
    if (!track || this.liveOn) return false
    const prev = update ? this.current : undefined
    let conditions =
      prev?.conditions ??
      (this.captured && {
        ...this.captured,
        range: [track.start, Math.min(this.duration, track.start + track.samples.length / SR)] as Segment,
      })
    if (track.parts?.length) conditions = { ...(conditions ?? this.importedConditions(track)), mixed: true }
    const edits = prev?.edits ?? []
    const a = conditions?.a4 ?? this.prefs.a4
    const recorded = corrected(track.frames, edits, false, a),
      guide = corrected(this.song.guide?.frames ?? [], edits, true, a)
    const evaluation =
      conditions && !conditions.mixed ? evaluate(recorded, guide, conditions.range, conditions) : undefined
    const { low, high, match, coverage } =
      evaluation?.stats ?? comparison(recorded, guide, a, conditions?.range)
    const summary: Summary = {
      id: update && this.current ? this.current.id : crypto.randomUUID(),
      alias: prev?.alias,
      folder: prev?.folder,
      source: this.song.uid,
      kind: this.song.kind,
      role: prev?.role ?? this.role,
      link: prev?.link ?? this.link,
      conditions,
      edits,
      coverage,
      taskId: prev?.taskId ?? this.coach.taskId,
      title: this.song.name,
      profile: this.prefs.profile,
      created: update && this.current ? this.current.created : Date.now(),
      voicedSeconds: conditions?.mixed
        ? undefined
        : Math.min(
            track.samples.length / SR,
            track.frames.filter((f) => f.hz > 0 && !f.harmonic && (f.confidence ?? 1) >= 0.5).length * 0.016,
          ),
      seconds: track.samples.length / SR,
      low,
      high,
      match,
      notes: [...this.notes],
      goal: this.goal,
      offset: this.offset,
      mix: { ...this.mix },
    }
    if (evaluation) summary.observation = evaluation.summary
    if (conditions?.mixed) {
      summary.match = null
      summary.coverage = null
      summary.low = Infinity
      summary.high = -Infinity
    }
    if (drillIndex(this.song) === 5 || (conditions?.intent && conditions.intent !== '따라 부르기'))
      summary.match = null
    this.current = summary
    try {
      await persist({ song: this.song, summary })
      await this.sync()
      if (this.current === summary) this.notify('레슨 기록에 저장했습니다.')
      return true
    } catch {
      if (this.current === summary) this.current = undefined
      this.notify('기기 저장 공간이 부족합니다. WAV로 내보내세요.')
      return false
    }
  }
  async describeTake(r: Summary, alias: string, folder: string) {
    const original = this.records.find((x) => x.id === r.id && x.profile === this.prefs.profile)
    if (!original) return
    const next = {
      ...original,
      alias: alias.trim().slice(0, 120),
      folder: folder
        .split('/')
        .map((x) => x.trim())
        .filter(Boolean)
        .join('/')
        .slice(0, 180),
    }
    await annotate(next)
    if (this.current?.id === r.id) this.current = next
    await this.sync()
  }
  async revise(edits: Edit[]) {
    if (!this.current) return
    const previous = this.current
    this.current = { ...previous, edits }
    if (!(await this.save(true)) && !this.current) {
      this.current = previous
      this.emit()
    }
  }
  async note(notes: Note[], goal = this.goal) {
    if (this.current) {
      const before = this.current
      const updated = { ...before, notes, goal }
      try {
        await annotate(updated)
      } catch {
        this.notify('노트를 저장하지 못했습니다. 저장 공간을 확인하고 다시 시도하세요.')
        return false
      }
      if (this.current !== before) return false
      this.current = updated
      void this.sync()
    }
    this.notes = notes
    this.goal = goal
    this.emit()
    return true
  }
  async recall(summary: Summary, compare = false, resume = false) {
    try {
      const song = await read(summary.id)
      if (summary.profile !== this.prefs.profile) return
      if (compare) {
        this.comparison = song.student
        this.coach.referenceId = summary.id
        this.coach.comparisonName = summary.role === '강사 시범' ? '강사 시범' : '이전 녹음'
        if (
          this.song.uid !== summary.source ||
          this.coach.key !== summary.conditions?.key ||
          this.coach.tempo !== summary.conditions?.tempo
        )
          this.notify('다른 곡 또는 조건입니다. 비교는 듣기 참고용입니다.')
        this.open(null)
        return
      }
      // The separated reference belongs to the library's original clock.
      delete song.reference
      // Lesson history holds the audio as heard while recording, without
      // the library's original PCM. Use its matching contour for later edits.
      if (song.guide?.pitch) {
        song.guide.pitch = { ...pitchFromFrames(song.guide.frames), method: song.guide.pitch.method }
      }
      this.reset(song)
      this.baseKey = summary.conditions?.key ?? 0
      this.baseBackingKey = summary.conditions?.backingKey ?? this.baseKey
      this.baseTempo = summary.conditions?.tempo ?? 1
      this.coach.taskId = summary.taskId
      this.current = summary
      this.notes = summary.notes
      this.goal = summary.goal
      this.offset = summary.offset ?? 0
      if (summary.mix) this.mix = { ...summary.mix }
      this.time = song.student?.start ?? 0
      if (resume && summary.conditions) {
        const [a, b] = summary.conditions.range
        if (b - a >= 0.25) this.setLoop([a, Math.min(this.duration, b)], true)
      }
      this.emit()
    } catch (e) {
      this.error(e)
    }
  }
  async delete(id: string) {
    const c = this.coach,
      p = c.profile
    if (!c.records.some((r) => r.id === id)) return
    await remove(id)
    if (p === c.profile) {
      const b = c.book
      const comments = b.comments.filter((x) => x.take !== id)
      if (
        c.update({
          comments,
          marks: b.marks.filter((x) => x.take !== id),
          voices: b.voices
            ?.filter((v) => v.take !== id)
            .map((v) => (v.model === id ? { ...v, model: undefined } : v)),
          journal: b.journal?.map((x) => (x.take === id ? { ...x, take: undefined } : x)),
          comps: b.comps?.map((x) => ({ ...x, cuts: x.cuts.filter((v) => v.take !== id) })),
          sets: b.sets.filter((x) => x.take !== id),
          pinned: b.pinned === id ? '' : b.pinned,
          tasks: b.tasks.map((x) => ({
            ...retainSubmissions(x, (take) => take !== id),
            demo: x.demo === id ? undefined : x.demo,
          })),
        })
      ) {
        for (const x of b.comments) if (x.take === id && x.media) await putAsset(p, x.id, null)
      }
      if (id === c.referenceId) {
        this.comparison = undefined
        c.referenceId = undefined
      }
      if (id === c.layerName) c.layer = undefined
      if (id === this.current?.id) this.current = undefined
    }
    await this.sync()
  }
  audioFile(type: 'mix' | 'student' | 'guide' | 'backing') {
    const student = this.song.student
    const data =
      type === 'backing'
        ? this.song.backing
        : type === 'mix' && student
          ? mix(
              student.samples,
              this.song.backing,
              student.start - this.offset,
              this.mix.student,
              this.mix.backing,
            )
          : this.song[type === 'guide' ? 'guide' : 'student']?.samples
    if (!data) throw Error('내보낼 오디오가 없습니다.')
    return wave(data)
  }
}
