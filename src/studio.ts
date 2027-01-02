import { inputRing } from './audio/inputRing.ts'
import { Accompaniment, type Band } from './audio/accompaniment.ts'
import { constrainedCapture } from './audio/capacity.ts'
import { detectedVowels } from './audio/articulation.ts'
import { heldTime } from './coach/next/monitor.ts'
import { StageTransport } from './coach/next/stageTransport.ts'
import type { StageAction } from './coach/next/stage.ts'
import { markVibrato, supportedLines } from './audio/stars.ts'
import { desktopJob } from './audio/desktop.ts'
import { captureInfo } from './coach/next/recovered.ts'
import { Recovery, recoveries } from './coach/tools/safety.ts'
import { locked } from './coach/tools/protect.ts'
import { blocked } from './coach/tools/routine.ts'
import {
  bedVersion,
  criteriaAtTempo,
  standard,
  dryChannel,
  resetDelay,
  routeKey,
  type InputSetup,
} from './coach/criteria.ts'
import { sameRender, type BackingSettings } from './audio/backing.ts'
import type { Separator } from './audio/separate.ts'
import { importSong, pendingSong, type ImportedSong } from './audio/importSong.ts'
import { serviceJob } from './audio/taskWorker.ts'
import { notice, ui, type Notice } from './i18n/index.ts'
import { drillIndex } from './audio/exercises.ts'
import { Conductor } from './coach/follow.ts'
import { evaluateForHistory } from './coach/performance.ts'
import {
  at,
  clamp,
  pitchFromFrames,
  SR,
  type Segment,
  type Song,
  type MixLevels,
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
import { copyStem, mix, wave } from './audio/mix.ts'
import { PlaybackBuffers, playbackLead, retainSource } from './audio/playback.ts'
import { compactPitchQuery, type View } from './charts/layout.ts'
import { openRange } from './charts/pitchRange.ts'
import type { PitchBands } from './charts/pitch.ts'
import { cancelMovies, recordMovies } from './charts/recording.ts'
import {
  readSong,
  removeSong,
  saveSong,
  saveSongBackground,
  songDuration,
  videoStorageWarning,
  type Original,
  type SongInfo,
  type SongBackground,
} from './library.ts'
import { list, read, putAsset, persist, annotate, remove, type Note, type Summary } from './history.ts'

import { retainSubmissions } from './coach/submissions.ts'
import { Session, type RunOptions } from './coach/session.ts'
import { comparison, corrected, type Edit } from './coach/analysis.ts'
export const savedTakeNotice = '레슨 기록에 저장했습니다.'

export type Modal =
  | 'coach'
  | 'import'
  | 'background'
  | 'lyrics'
  | 'library'
  | 'training'
  | 'shape'
  | 'records'
  | 'settings'
  | 'mixer'
  | 'accompany'
  | 'loop'
  | 'notes'
  | 'export'
  | 'help'
  | 'profiles'
  | 'tempo'
  | null
type Audition = 'filter' | 'model' | 'reference' | 'student' | 'original' | 'bed'
type Mode = 'play' | 'listen' | 'record'
type Mix = keyof MixLevels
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
  jpHints: { ruby: true, roman: true, ko: true, meaning: true },
}
import { mergeLine, cueMatches, keepDiction } from './coach/tools/words.ts'
import { detector } from './audio/provenance.ts'
import { tr as routeText } from './coach/tools/catalog.ts'
const noticeTextStereo = () =>
  routeText(
    '두 입력 채널을 확인해 주세요. 한 채널만 있으면 처리음 참고로 바꾸거나 스테레오 파일을 여세요.',
    'Two input channels required. Choose processed-only or open a stereo file.',
    '入力2チャンネルを確認。処理音のみかステレオファイルを選択。',
  )
export class Studio {
  screenLocked = locked()
  recovery?: Recovery
  pendingRecovery = false
  armedLead?: Float32Array
  async checkRecovery() {
    const p = this.prefs.profile
    const items = await recoveries(p).catch(() => [])
    if (p === this.prefs.profile) {
      this.pendingRecovery = items.some((x) => x !== this.recovery?.id)
      this.emit()
    }
  }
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
  trainingDrill = 0
  modal: Modal = null
  parentMenu: Modal = null
  song = emptyPractice()
  pitchBackground?: SongBackground
  showBackground = false
  backgroundOpacity = 32
  get visibleBackground() {
    if (
      this.showBackground &&
      !this.conditions?.speech &&
      (this.layout === 'pitch' || this.layout === 'combined')
    )
      return this.pitchBackground
  }
  raw?: Original
  // Recalled PCM already contains these corrections. Keep them tied to that buffer.
  private recordedBacking = new WeakMap<
    Float32Array,
    { source?: string | false; cents: number; rate: number }
  >()
  library?: { id: string; state: 'saving' | 'saved' | 'failed' }
  mode?: Mode
  audition?: Audition
  filtered?: { samples: Float32Array; range: Segment; rewind?: boolean; onEnd?: () => void }
  time = 0
  zoom = window.innerWidth < 600 ? 7 : 14
  lensOpen = false
  // View adjustments do not change the saved pitch window, audio or export.
  pitchViewport?: Segment | 'full'
  displayedRange: Segment = openRange
  pitchInk: import('./charts/voiceInk.ts').VoiceInk = 'breath'
  pitchVolume = false
  private shapeOrigin?: { song: Song; time: number; viewStart?: number }
  pitchDeviation = true
  bandFractions: PitchBands = {}
  showLyrics = true
  pitchA = true
  pitchB = true
  pitchVoice = true
  layout: View = 'pitch'
  waveDecibels = true
  // A stored manual offset survives a reload. Verification belongs to this
  // session, since hardware could have changed while the app was closed.
  prefs: typeof defaults = { ...defaults, ...preference('studio-v1', defaults), checked: false }
  focus = this.prefs.pitchFocus && matchMedia(compactPitchQuery).matches
  timingHint = this.prefs.latency ? '저장한 보정값입니다. 현재 연결에서 다시 확인하세요.' : ''
  private refreshPorts?: () => Promise<void>
  mix: MixLevels = { guide: 0, backing: 0.85, student: 1 }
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
  microphoneDenied = false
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
  private stageAudio?: StageTransport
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
  monitorReport?: import('./audio/core.ts').Frame[]
  private endMonitor?: () => void
  private monitorBase = 0
  lastSample = 0
  private lastEffect = 0
  head = 0
  sources: AudioBufferSourceNode[] = []
  private scheduled = new PlaybackBuffers()
  private clicks = new Set<OscillatorNode>()
  gains: Partial<Record<Mix, GainNode>> = {}
  wake?: WakeLockSentinel
  private timer = 0
  constructor() {
    void this.sync()
    void this.checkRecovery()
    if (androidApp) {
      void watchNativeAudio(this.routeChanged).catch(() => {
        this.timingHint = '장치 변경을 감지할 수 없습니다. 연결을 바꾼 뒤 다시 측정하세요.'
      })
      // A completed import may outlive the WebView. Restore the committed library
      // entry once, with the normal profile check, without re-running any models.
      const id = preference<string>(pendingSong, '')
      if (id) void this.loadSong(id).finally(() => localStorage.removeItem(pendingSong))
    } else this.refreshPorts = watchAudioPorts(this.routeChanged)
    window.addEventListener('storage', (e) => {
      if (e.key !== 'stvorhy-screen-lock') return
      const value = locked()
      if (value === this.screenLocked) return
      this.screenLocked = value
      if (value) {
        this.stop()
        this.coach.cancelTransition()
        this.open(null)
      }
      this.emit()
    })
    window.addEventListener('pagehide', () => {
      this.coach.cancelTransition()
      this.stop()
      void this.ctx?.suspend()
    })
    document.addEventListener('visibilitychange', () => {
      // Android also hides the WebView while asking for microphone permission.
      if (document.hidden && this.liveOn && this.androidInput) this.stop()
      // Hidden WebViews can freeze the refill timer while audio keeps playing.
      else if (document.hidden && this.mode && this.ctx)
        this.scheduled.ahead(this.ctx, this.anchor, this.anchor + this.end - this.start, this.sources, true)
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
    if (m === 'background') this.toast = ''
    if (m === 'shape' && this.modal !== 'shape') {
      if (
        this.liveOn ||
        this.waiting ||
        this.stage ||
        this.coach.run ||
        !this.song.student ||
        this.coach.predict
      )
        return
      if (this.mode) this.stop()
      this.shapeOrigin = { song: this.song, time: this.time, viewStart: this.viewStart }
    }
    if (this.modal === 'shape' && m !== 'shape' && this.shapeOrigin) {
      const { song, time, viewStart } = this.shapeOrigin
      this.shapeOrigin = undefined
      if (this.song === song) {
        if (this.filtered) this.stop()
        this.time = time
        this.viewStart = viewStart
      }
    }
    if (this.modal === 'mixer' && !this.stage && this.library && m !== 'mixer') void this.keepSong()
    this.parentMenu =
      (this.modal === 'library' && (m === 'profiles' || m === 'import')) ||
      (this.modal === 'records' && m === 'profiles')
        ? this.modal
        : null
    if (this.modal === 'coach' && m !== 'coach') {
      this.coach.releaseOutputs()
      this.coach.pitchDraft = undefined
      this.coach.toolSelection = undefined
      this.coach.stopTone?.()
      this.coach.stopTone = undefined
    }
    if (this.modal === 'training' && m !== 'training') this.trainingDrill = 0
    this.modal = m
    if (!m && this.coach.pendingTool) queueMicrotask(() => this.coach.finishMaterial())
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
  configureInput(next: InputSetup) {
    if (this.liveOn || this.waiting) return false
    const before = this.coach.book.inputSetup
    const changed = routeKey(next) !== routeKey(before)
    const setup = changed ? resetDelay(next, this.prefs.latency, this.prefs.checked) : next
    if (!this.coach.update({ inputSetup: setup })) return false
    if (changed) this.routeChanged()
    return true
  }
  private rememberDelay() {
    const setup = this.coach.book.inputSetup
    if (this.prefs.checked || this.prefs.latency || setup?.checkedAt)
      this.coach.update({ inputSetup: resetDelay(setup, this.prefs.latency, this.prefs.checked) })
  }
  private routeChanged = () => {
    window.dispatchEvent(new Event('studio-audiochange'))
    if (!this.prefs.checked && !this.prefs.latency && !this.coach.calibration && !this.coach.run?.check)
      return
    // Do not move the transport or rewrite the conditions of a previous take.
    if (this.liveOn && this.captured) this.captured.checked = false
    if (this.coach.run?.check) this.coach.run.check.changed = true
    this.rememberDelay()
    this.set({ latency: 0 })
    this.timingHint = '오디오 연결이 바뀌어 보정을 해제했습니다. 지연을 다시 확인하세요.'
    this.notify(this.timingHint)
  }
  set(p: Partial<typeof defaults>) {
    if (p.profile && p.profile !== this.prefs.profile) {
      const path = routeKey(this.coach.book.inputSetup)
      this.coach.switchProfile(p.profile)
      if (routeKey(this.coach.book.inputSetup) !== path) p = { ...p, latency: 0, checked: false }
    }
    if (p.device !== undefined && p.device !== this.prefs.device) {
      this.rememberDelay()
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
    if (p.profile) {
      this.armedLead = undefined
      this.pendingRecovery = false
      void this.checkRecovery()
    }
    if (p.checked) this.coach.update({ inputSetup: { ...this.coach.book.inputSetup, checkedAt: Date.now() } })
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
  // head stays relative to the transport origin even when a monitor
  // rolls the front of the PCM window forward.
  get bufferedHead() {
    return this.head - (this.mode === 'listen' ? this.monitorBase : 0)
  }
  get pitchGuide() {
    return this.pitchA || (!!this.song.duet && this.pitchB)
  }
  // Selecting a contour changes the display reference only. Playback and
  // saved takes still use the original tracks and independent mixer gains.
  get pitchSolo(): 'A' | 'B' | undefined {
    if (
      !this.song.duet ||
      this.pitchA === this.pitchB ||
      (this.layout !== 'pitch' && this.layout !== 'combined')
    )
      return undefined
    return this.pitchA ? 'A' : 'B'
  }
  get pitchTarget() {
    return this.pitchSolo === 'B' ? this.song.duet : this.song.guide
  }
  get guide() {
    return at(this.pitchTarget?.frames, this.time)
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
  get canAccompany() {
    return (
      this.free &&
      !this.song.backing &&
      !this.song.pulse &&
      !this.coach.run &&
      !this.coach.humming &&
      !this.coach.holdMeter &&
      !this.coach.recital
    )
  }
  band: Band = { model: 'nano-light', role: 6 }
  bandVolume = 0.65
  accompaniment?: Accompaniment
  startBand(band: Band, mode: 'listen' | 'record') {
    if (!this.canAccompany || this.waiting || this.stage || this.mode === 'play') return
    this.band = band
    this.open(null)
    if (!this.liveOn) void this.begin(mode, band)
    else this.attachBand(band)
  }
  private attachBand(band: Band) {
    if (!this.ctx || !this.liveOn || !this.canAccompany) return
    this.accompaniment?.stop()
    if (this.mode === 'record' && this.song.student) cancelMovies(this.song.student)
    try {
      const player = new Accompaniment(
        this.ctx,
        band,
        this.prefs.bpm,
        this.prefs.a4,
        this.bandVolume,
        (error) => {
          if (player !== this.accompaniment) return
          if (error) {
            this.accompaniment = undefined
            this.notify(ui(error))
          } else this.emit()
        },
      )
      this.accompaniment = player
      player.start()
    } catch {
      this.accompaniment = undefined
      this.notify(ui('반주 출력을 시작할 수 없습니다.'))
    }
    this.emit()
  }
  stopBand() {
    this.accompaniment?.stop()
    this.accompaniment = undefined
    this.emit()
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
    this.monitorReport = undefined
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
    this.pitchBackground = undefined
    this.showBackground = !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.library = undefined
    this.showLyrics = true
    this.pitchA = this.pitchB = this.pitchVoice = true
    this.pitchViewport = undefined
    this.time = 0
    // Leave room for the two volume contours on a phone, even without lyrics.
    const detail = song.lyrics || (song.guide?.frames.length && this.pitchInk !== 'line')
    this.zoom =
      this.coach.book.sweep ?? (detail ? (window.innerWidth < 600 ? 4 : 8) : window.innerWidth < 600 ? 7 : 14)
    this.raw = undefined
    this.mix = {
      guide: song.guide ? (song.student ? 0 : 0.65) : 0,
      backing: 0.85,
      student: 1,
      duet: song.duet ? (song.student ? 0 : 0.65) : undefined,
      bgv: song.bgv ? 0.85 : undefined,
    }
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
    const form =
      this.modal === 'import' ||
      this.modal === 'background' ||
      this.modal === 'export' ||
      this.modal === 'mixer'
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
      this.coach.finishMaterial()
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
  async setPitchBackground(source?: AudioSource) {
    const library = this.library
    if (library?.state !== 'saved' || this.liveOn) return
    this.toast = ''
    await this.task(
      async (signal) => {
        let background: SongBackground | undefined
        if (source) {
          let file: File
          if (source instanceof File) file = source
          else {
            const { data } = await readYoutube(
              source.videoId,
              signal,
              ({ stage, percent }) => this.progress({ stage, progress: percent / 100 }),
              true,
            )
            file = new File([data], 'background.mp4', { type: 'video/mp4' })
          }
          signal.throwIfAborted()
          background = await (await import('./audio/background.ts')).prepareBackground(file, signal)
        }
        signal.throwIfAborted()
        if (this.library !== library) return
        this.progress({ stage: '곡 보관함에 저장 중', progress: 0 })
        if (!(await saveSongBackground(library.id, background))) throw Error('배경을 저장하지 못했습니다.')
        this.pitchBackground = background
        this.showBackground = !!background
      },
      '피치 그래프 배경',
      { foregroundOnly: true },
    )
  }
  async load(
    source: AudioSource,
    mode: ImportMode,
    bed?: AudioSource,
    language?: LyricLanguage,
    separator?: Separator,
    originalBacking = false,
    includeVideo = source instanceof File,
  ) {
    const file = source instanceof File ? source : undefined
    await this.task(
      async (signal) => {
        const downloads: (Download & { name: string })[] = []
        const fetchTrack = async (input: AudioSource, name: string, videoOnly = false) => {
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
            const { data, title } = await readYoutube(input.videoId, signal, update, videoOnly)
            update({ stage: '완료', percent: 100 })
            return { data, title: title.trim().replace(/[\r\n]+/g, ' ') || 'YouTube · ' + input.videoId }
          } catch (e) {
            throw Error(name + ' · ' + (e instanceof Error ? e.message : String(e)))
          }
        }
        // The optional picture never changes the quality or timing of the
        // original audio. A missing video stream must not cancel the song.
        const wantPicture = includeVideo && !file && mode !== 'bed' && mode !== 'student'
        const [{ data, title }, bedTrack, picture] = await Promise.all([
          fetchTrack(source, mode === 'bed' ? '반주' : mode === 'student' ? '수강생' : '원곡'),
          bed && fetchTrack(bed, '반주'),
          wantPicture
            ? fetchTrack(source, '배경 영상', true).then(
                ({ data }) => new Blob([data], { type: 'video/mp4' }),
                () => undefined,
              )
            : undefined,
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
            this.song.backingVocals = undefined
            this.song.bedName = bedName
            this.song.separated = false
            // A correction for the previous file does not belong to a new backing.
            this.backingKey = this.key
            this.baseBackingKey = this.baseKey
            this.raw = adjusted
              ? {
                  guide: this.raw?.guide ?? this.song.guide.samples,
                  duet: this.raw?.duet ?? this.song.duet?.samples,
                  wetGuide: this.raw?.wetGuide ?? this.song.wetGuide,
                  bgv: this.raw?.bgv ?? this.song.bgv,
                  backing,
                }
              : undefined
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
          const track = {
            samples: result.guide,
            frames: result.frames,
            pitch: result.pitch,
            start: 0,
            engine: detector(result.engine),
            selected: 'solo',
          }
          // A file on its own is a take. Don't turn it into a reference,
          // reuse an old recording's duration or add it to the song library.
          signal.throwIfAborted()
          if (!this.song.guide && !this.song.backing)
            this.reset({
              name: title,
              kind: file ? '내 파일' : 'YouTube',
              duration: track.samples.length / SR,
            })
          this.song.student = track
          this.role = '수강생'
          this.captured = this.importedConditions(track)
          this.link = undefined
          this.current = undefined
          this.time = 0
          this.mix.guide = 0
          if (this.song.duet) this.mix.duet = 0
          if (this.song.wetGuide) this.mix.reverb = 0
          this.comparison = undefined
          this.viewStart = undefined
          this.activeLoop = false
          this.loop = undefined
          if (this.song.kind === '예시') this.song.kind = '트레이닝'
          this.song.duration = Math.max(this.song.duration, track.samples.length / SR)
          this.notify(
            this.song.guide
              ? '수강생 음성을 비교 트랙에 추가했습니다.'
              : routeText(
                  '내 녹음을 열었습니다. 테이크 복습에서 확인하세요.',
                  'Take opened. Open Take review to listen.',
                  '録音を開きました。テイク復習で確認できます。',
                ),
          )
          return
        }
        const request = {
          data,
          title,
          bed: bedTrack,
          mode,
          separator,
          originalBacking,
          includeVideo,
          picture,
          language,
          gate: this.prefs.gate,
          profile: this.prefs.profile,
        }
        const transfer = [data, bedTrack?.data].filter((v): v is ArrayBuffer => v instanceof ArrayBuffer)
        const { song, library, warning, offset, video } = await (serviceJob<ImportedSong>(
          signal,
          'import',
          request,
          this.progress,
          transfer,
        ) ?? importSong(request, signal, this.progress))
        signal.throwIfAborted()
        this.reset(song)
        this.pitchBackground = video
        this.offset = offset
        if (song.backing && !song.duet) {
          this.mix.guide = 0
          if (!song.bgv && !warning) this.notify('반주만 재생합니다. 믹서에서 가이드를 켤 수 있어요.')
        }
        if (warning) this.notify(warning)
        else if (wantPicture && !picture) this.notify('배경 영상을 가져오지 못했습니다.')
        if (library) {
          this.library = library
          if (!document.hidden && preference(pendingSong, '') === library.id)
            localStorage.removeItem(pendingSong)
        } else await this.keepSong(true)
      },
      file ? '파일 읽기' : mode === 'bed' ? 'YouTube 반주 가져오기' : 'YouTube 오디오 가져오기',
      {
        downloading: !file || (!!bed && !(bed instanceof File)),
        // Android's isolated processing WebView has no network access.
        // The foreground owns both the Pod and its cancellation/cleanup.
        foregroundOnly: typeof separator === 'object' && separator.runpod,
      },
    )
  }
  async updateLyrics(
    lyrics: Song['lyrics'],
    retained?: Track['diction'],
    keepPanel = false,
    restore = false,
  ) {
    if (!this.song.lyrics && lyrics) this.zoom = Math.min(this.zoom, window.innerWidth < 600 ? 4 : 8)
    const previous = this.song.lyrics?.cues,
      updated = lyrics?.cues
    let guideChanged = false
    if (
      previous &&
      (previous.length !== updated?.length ||
        previous.some((v, i) => v.text !== updated?.[i]?.text || v.t !== updated?.[i]?.t))
    ) {
      if (this.song.student) delete this.song.student.diction
      if (this.song.guide?.frames.some((f) => f.stars != null)) {
        markVibrato(this.song.guide, [])
        guideChanged = true
      }
      // A neighbouring boundary also limits the alignment window.
      if (lyrics && !restore) {
        const matches = cueMatches(previous, lyrics.cues)
        lyrics = {
          ...lyrics,
          cues: lyrics.cues.map((cue, i) => (matches[i] >= 0 ? cue : { ...cue, alignment: undefined })),
        }
      }
    }
    if (retained && this.song.student) this.song.student.diction = retained
    const undo = this.coach.lyricUndo
    if (undo && !restore && keepPanel && !undo.applied) {
      undo.applied = lyrics?.cues
      undo.take = this.current?.id
      undo.previous.language = this.song.lyrics?.language
    } else this.coach.lyricUndo = undefined
    this.song.lyrics = lyrics
    this.showLyrics = true
    if (keepPanel && this.modal === 'coach') this.emit()
    else this.open(null)
    if (this.library) await this.keepSong(guideChanged)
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
      if (this.library) await this.keepSong(true)
      if (this.current) await this.save(true)
    }, 'STARS · 가사와 비브라토 분석')
  }
  async transcribe(language: LyricLanguage) {
    const guide = this.song.guide
    if (!guide || this.liveOn) return
    await this.task(async (signal) => {
      const lyrics = await recognizeLyrics(guide.samples, language, signal, this.progress)
      if (signal.aborted) return
      const original = this.song.lyrics?.cues
      if (!original?.some((v) => v.locked)) return this.updateLyrics(lyrics)
      const cues = mergeLine(original, [0, this.duration], lyrics.cues)
      const saved = keepDiction(original, cues, this.song.student?.diction)
      await this.updateLyrics(
        {
          ...lyrics,
          language: cues.some((x) => x.lang && x.lang !== 'ja') ? 'multi' : lyrics.language,
          cues,
        },
        saved,
      )
    }, '한글 발음 준비')
  }
  async diction(voice: boolean) {
    const song = this.song,
      track = voice ? song.student : song.guide,
      lyrics = song.lyrics
    if (!track || !lyrics || this.liveOn || (voice && (this.demo || this.conditions?.mixed))) return
    const resume =
      this.modal === 'coach' && this.coach.tool && this.coach.tool !== 'find'
        ? { tool: this.coach.tool, range: this.coach.toolSelection?.range ?? this.coach.range }
        : undefined
    await this.task(async (signal) => {
      const result = await alignDiction(track, lyrics.cues, signal, this.progress)
      if (this.song !== song || song.lyrics !== lyrics || signal.aborted) return
      const count = detectedVowels(result)
      if (!count)
        throw Error(
          lyrics.language === 'ja' || lyrics.cues.some((q) => q.lang === 'ja' || q.kana || q.mora)
            ? '모음 위치를 찾지 못했어요. 노래할 소리와 모라별 시각을 확인하고 반주 없이 다시 불러 보세요.'
            : '모음의 근거가 부족합니다. 한글 발음 한 음절과 가사 시각을 확인하세요.',
        )
      if (voice) {
        track.diction = result.map((v, i) => (lyrics.cues[i].locked ? (track.diction?.[i] ?? v) : v))
        if (this.current) await this.save(true)
      } else {
        const cues = lyrics.cues.map((v, i) => (v.locked ? v : { ...v, alignment: result[i] ?? undefined }))
        await this.updateLyrics({ ...lyrics, cues })
      }
      if (!resume) this.coach.show(voice ? '복습' : '곡 연습')
      this.notify(notice('모음 {}개 추정 · 직접 입력한 위치는 유지했습니다.', count))
    }, '발음 경계 정렬')
    if (resume && this.song === song && !this.modal) this.coach.browse(resume.tool, resume.range)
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
      // Preserve the first delayed pass once. A later swap must not
      // destroy the preview samples used for the revision overlay.
      if (!track.originalFrames) {
        track.originalFrames = track.frames
        track.originalEngine = track.engine
      }
      track.priorFrames = track.frames
      track.priorEngine = track.engine
      track.engine = detector(result.engine) + ' · offline'
      track.frames = result.frames
      if (this.current) await this.save(true)
    }, '녹음 정밀 분석')
  }
  get backingIdentity() {
    const samples = this.raw?.backing ?? this.song.backing
    const baked = samples && this.recordedBacking.get(samples)
    const { rate, cents } = this.backingSettings
    return {
      source: baked?.source ?? bedVersion(samples),
      cents: (baked?.cents ?? 0) + cents,
      rate: (baked?.rate ?? 1) * rate,
      bakedCents: baked?.cents ?? 0,
    }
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
        const raw: Original = this.raw ?? {
          guide: guide?.samples,
          duet: this.song.duet?.samples,
          wetGuide: this.song.wetGuide,
          bgv: this.song.bgv,
          backing: this.song.backing,
        }
        const rate = options.correction?.rate ?? raw.rate ?? 1
        const cents = options.correction?.cents ?? raw.cents ?? 0
        const backingTempo = tempo * rate
        const pitchShift = backingKey + cents / 100
        const backingOnly =
          !!guide &&
          tempo === this.tempo &&
          key === this.key &&
          (backingKey !== this.backingKey || !!options.correction)
        const guideOnly =
          tempo === this.tempo &&
          backingKey === this.backingKey &&
          key !== this.key &&
          (!options.correction || sameRender(options.correction, this.backingSettings))
        let track = guide,
          duet = this.song.duet,
          wetGuide = this.song.wetGuide,
          bgv = this.song.bgv,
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
              wetGuide: raw.wetGuide?.slice(),
              bgv: raw.bgv?.slice(),
              pitch,
            },
            this.prefs.gate,
            signal,
            this.progress,
            this.notify,
          )
          wetGuide = result.wetGuide
          bgv = result.bgv
          track = {
            samples: result.guide,
            frames: result.frames,
            pitch: result.pitch,
            start: 0,
            engine: guide?.engine ?? detector(result.engine),
            selected: guide?.selected,
            fallback: guide?.fallback,
          }
          if (duet && raw.duet) {
            const second = await analyze(
              raw.duet.slice(),
              undefined,
              {
                tempo,
                key,
                backingKey: pitchShift,
                pitch: duet.pitch ?? pitchFromFrames(duet.frames, this.tempo, this.key),
              },
              this.prefs.gate,
              signal,
              this.progress,
              this.notify,
            )
            duet = { ...duet, samples: second.guide, frames: second.frames, pitch: second.pitch, start: 0 }
          }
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
              mora: cue.mora?.map((m) => ({ ...m, offset: m.offset * factor })),
              marks: cue.marks?.map((t) => t * factor),
              plannedEnd: cue.plannedEnd == null ? undefined : cue.plannedEnd * factor,
              turns: cue.turns?.map((t) => t * factor),
              melisma: cue.melisma?.map((t) => t * factor),
              alignment: undefined,
              coda: cue.coda == null ? undefined : cue.coda * factor,
              consonant: cue.consonant == null ? undefined : cue.consonant * factor,
              vowel: cue.vowel == null ? undefined : cue.vowel * factor,
            })),
          },
          guide: track,
          duet,
          wetGuide,
          bgv,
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
    if (this.coach.run?.follow?.silent && id !== 'student') return
    this.mix[id] = n
    const gain = this.gains[id]
    if (gain) gain.gain.setTargetAtTime(n, gain.context.currentTime, 0.01)
    this.emit()
  }
  play = (mode: Mode = 'play') => {
    if (this.coach.recital && mode !== 'play') return
    if (this.waiting || this.stage) return
    if (this.coach.run) {
      this.stop()
      return
    }
    if (this.mode && (this.coach.humming || this.coach.holdMeter)) {
      this.stop()
      return
    }
    // Carry the explicit choice only across Monitor → Record. Never auto-arm
    // a later take, a recalled lesson, playback or a microphone exercise.
    const band = this.mode === 'listen' && mode === 'record' ? this.accompaniment?.band : undefined
    if (this.mode) {
      const stop = this.mode === mode || mode === 'play' || this.mode === 'record'
      this.stop()
      if (stop) return
    }
    if (mode === 'play' && !this.hasAudio) {
      this.notify('마이크나 녹음 버튼으로 자유 연습을 시작하세요.')
      return
    }
    void this.begin(mode, band)
  }
  playFiltered(samples: Float32Array, range: Segment, options?: { rewind: boolean; onEnd?: () => void }) {
    if (this.liveOn || this.waiting || this.stage || this.coach.run) return
    this.stop()
    this.filtered = { samples, range, ...options }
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
  async microphone(recording = false) {
    const ctx = this.ctx!
    const dry = dryChannel(this.coach.book.inputSetup)
    const both = recording && dry != null && !this.coach.run?.check
    const stereoError = () => Error(noticeTextStereo())
    if (androidApp && dry != null) throw stereoError()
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
        channelCount: dry == null ? { ideal: 1 } : { exact: 2 },
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      },
    }))
    void this.refreshPorts?.()
    const channelCount = stream.getAudioTracks()[0]?.getSettings?.().channelCount
    if (dry != null && channelCount != null && channelCount < 2) throw stereoError()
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
      let ring = inputRing(both)
      const connect = () =>
        new AudioWorkletNode(ctx, 'vocal-input', {
          processorOptions: { dry, both, ring },
        })
      let input: AudioWorkletNode
      try {
        input = connect()
      } catch (error) {
        if (!ring) throw error
        ring = undefined
        input = connect()
      }
      this.input = input
      input.port.onmessage = ({ data }) => {
        if (this.input !== input) return
        if (ring && data.slot != null) {
          const { pcm, wet } = ring.slots[data.slot]
          if (!Atomics.load(ring.busy, data.slot)) return
          try {
            this.capture(pcm, data.end, ctx.sampleRate, wet, true)
          } finally {
            Atomics.store(ring.busy, data.slot, 0)
          }
          return
        }
        if (data.missing || (both && !data.wet)) {
          if (this.captured) this.captured.mixed = true
          this.stop()
          this.error(stereoError())
          return
        }
        this.capture(data.pcm, data.end, ctx.sampleRate, data.wet, !!ring)
      }
    } catch {
      if (dry != null && channelCount !== 2) throw stereoError()
      const input = (this.input = ctx.createScriptProcessor(1024, dry == null ? 1 : 2, 1))
      input.onaudioprocess = (e) => {
        if (this.input === input)
          this.capture(
            e.inputBuffer.getChannelData(dry ?? 0),
            ctx.currentTime,
            ctx.sampleRate,
            both ? e.inputBuffer.getChannelData(1 - dry!) : undefined,
          )
      }
    }
    source.connect(this.input)
    this.input.connect(ctx.destination)
  }
  capture(
    pcm: Float32Array,
    end: number,
    rate = this.ctx!.sampleRate,
    wet?: Float32Array,
    shortPacket = false,
  ) {
    if (!this.liveOn || !this.song.student) return
    const delay = this.inputDelay
    const t = end - this.anchor - delay
    if (t <= 0 || t - pcm.length / rate >= this.end - this.start) return
    // A moving estimate of outputLatency causes audible gaps at packet boundaries.
    // Freeze it for each transport run and keep the fractional resampling phase.
    const limit = this.coach.run?.layerLoop?.length ?? Math.floor((this.end - this.start) * SR)
    const finish = Math.min(Math.ceil(t * SR), limit)
    const start = Math.max(0, Math.ceil((t - pcm.length / rate) * SR))
    const track = this.song.student
    // A monitor only needs a short look-behind for live pitch, timbre and beat
    // estimators. Keep absolute transport time and index this rolling PCM window
    // separately from an explicit take's fixed origin and recovery chunks.
    if (this.mode === 'listen' && finish - this.monitorBase > track.samples.length) {
      const base = Math.max(0, finish - 7 * SR)
      const shift = base - this.monitorBase
      track.samples.copyWithin(0, shift)
      track.samples.fill(0, Math.max(0, track.samples.length - shift))
      this.monitorBase = base
      track.start = this.start + base / SR
    }
    const base = this.mode === 'listen' ? this.monitorBase : 0
    if (finish - base > track.samples.length) track.samples = growCapture(track.samples, finish - base, limit)
    if (wet && track.effectReturn && finish > track.effectReturn.length)
      track.effectReturn = growCapture(track.effectReturn, finish, limit)
    const other = track.effectReturn
    for (let i = Math.max(start, base); i < finish; i++) {
      const pos = (i / SR - t) * rate + pcm.length - 1
      const j = Math.floor(pos),
        u = pos - j
      track.samples[i - base] = (1 - u) * (pcm[j] ?? this.lastSample) + u * (pcm[j + 1] ?? this.lastSample)
      if (wet && other) other[i] = (1 - u) * (wet[j] ?? this.lastEffect) + u * (wet[j + 1] ?? this.lastEffect)
    }
    if (wet) this.lastEffect = wet[wet.length - 1]
    this.lastSample = pcm[pcm.length - 1]
    this.head = finish
    this.recovery?.append(track, finish)
    this.live!.capture(finish - base, t + this.start, this.prefs.gate, shortPacket)
    this.accompaniment?.capture(pcm, end - delay, rate, this.anchor)
  }
  // Enrollment uses the same device, sample clock and rolling monitor as
  // practice, with an empty guide and no click, reporting or take storage.
  private tractMonitor = false
  async begin(mode: Mode, band?: Band, enroll = false) {
    if (
      enroll &&
      (mode !== 'listen' || this.mode || this.waiting || this.stage || this.coach.run || this.coach.recital)
    )
      return
    const lead = mode === 'record' && !this.coach.run?.groupPart ? this.armedLead : undefined
    this.armedLead = undefined
    if (
      mode === 'record' &&
      this.coach.book.limits &&
      !this.coach.run?.check &&
      this.coach.run?.role !== '강사 시범'
    ) {
      const reason = blocked(
        this.coach.book.limits,
        this.coach.records,
        this.song.guide?.frames ?? [],
        this.activeLoop && this.loop ? this.loop : [0, this.duration],
        this.prefs.a4,
      )
      if (reason) {
        this.coach.cancel()
        this.coach.browse('J06')
        this.notify(
          reason === 'high' ? ui('오늘의 최고음을 넘습니다.') : ui('오늘의 반복 횟수에 도달했습니다.'),
        )
        return
      }
    }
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
    let startingInput = false
    let retry: RunOptions['log']
    this.waiting = true
    this.emit()
    try {
      if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.ctx.addEventListener('sinkchange', this.routeChanged)
      await this.ctx.resume()
      if (id !== this.requestId) return
      if (mode !== 'play') {
        startingInput = true
        await this.microphone(mode === 'record')
        startingInput = false
        this.microphoneDenied = false
      }
      if (id !== this.requestId) {
        this.stop()
        return
      }
      if (mode !== 'play' && !enroll) this.monitorReport = undefined
      if (mode === 'listen') {
        const { song, current, captured, time, comparison, loop, activeLoop, viewStart, link, role } = this
        const { comparisonName, referenceId } = this.coach
        const report = !enroll && !this.hasAudio && !this.coach.humming && !this.coach.holdMeter
        this.tractMonitor = enroll
        this.song = enroll ? emptyPractice() : { ...song }
        this.endMonitor = () => {
          this.tractMonitor = false
          const voice = this.song.student
          if (voice && voice !== song.student) {
            if (report && voice.frames.length) this.monitorReport = voice.frames.slice(-22500)
            voice.samples.fill(0)
            voice.samples = new Float32Array()
          }
          this.lastSample = this.lastEffect = this.monitorBase = 0
          Object.assign(this, {
            song,
            current,
            captured,
            time,
            comparison,
            loop,
            activeLoop,
            viewStart,
            link,
            role,
          })
          Object.assign(this.coach, { comparisonName, referenceId })
        }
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
        const input = this.stream?.getAudioTracks()[0]?.getSettings?.()
        const drill = drillIndex(this.song)
        const backingIdentity = this.backingIdentity
        this.captured = {
          bed: bedVersion(this.song.backing),
          sourceBed:
            this.song.backing && drill != null && drill >= 0 && !this.song.bedName
              ? 'exercise-click'
              : backingIdentity.source,
          span: this.duration,
          rate: backingIdentity.rate,
          cents: backingIdentity.cents,
          criteria: criteriaAtTempo(
            {
              ...standard,
              ...(c.run?.reviewCriteria ?? c.book.criteria?.[this.song.uid ?? '']),
              drill,
            },
            c.tempo,
          ),
          input: {
            ...c.book.inputSetup,
            agc: input?.autoGainControl,
            noiseSuppression: input?.noiseSuppression,
            echo: input?.echoCancellation === undefined ? undefined : !!input.echoCancellation,
            rate: this.ctx?.sampleRate,
          },
          part: c.run?.groupPart ?? c.book.tasks.find((t) => t.id === c.taskId)?.part ?? c.book.part,
          plan: this.song.lyrics?.cues.some((v) => v.breath || v.alternate)
            ? c.planB
              ? 'B'
              : 'A'
            : undefined,
          support: c.run?.echo
            ? '시범 뒤'
            : this.mix.guide || this.mix.duet || c.layer
              ? '가이드'
              : this.mix.backing && this.song.backing
                ? '반주만'
                : '무반주',
          instruction: c.run?.instruction || c.book.expression || undefined,
          mixed:
            !!c.book.mixed ||
            !!(c.book.inputSetup?.effects?.enabled && c.book.inputSetup.effects.mode === 'mix'),
          layer: c.run?.layerLoop ? 'N092' : c.layer && !c.run?.stage ? c.layerName : undefined,
          mixLevel: c.run?.layerLoop ? 1 : c.layer && !c.run?.stage ? c.layerGain : undefined,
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
        // Replay marks point into one take. Keep its saved copy and carry
        // the singer's other lesson notes into the new take as usual.
        if (mode === 'record') this.notes = this.notes.filter((note) => !note.marked)
        this.head = 0
        const seconds = this.free || c.run?.follow ? Infinity : this.captured.range[1] - this.time
        this.song.student = {
          start: this.time,
          samples: captureBuffer(mode === 'listen' ? 10 : seconds),
          frames: [],
          engine: detector('DSP'),
          selected: 'solo',
          preRoll: lead,
          effectReturn:
            mode === 'record' && dryChannel(c.book.inputSetup) != null && !c.run?.check
              ? captureBuffer(seconds)
              : undefined,
        }
        this.armedLead = undefined
        if (mode === 'record' && !c.run?.check)
          this.recovery = new Recovery(
            this.prefs.profile,
            () => this.notify(ui('임시 녹음 보관에 실패했습니다.')),
            captureInfo(
              this.song,
              c.setting,
              this.time,
              Number.isFinite(seconds) ? this.time + seconds : undefined,
              this.library?.id,
            ),
          )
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
      if (band) this.attachBand(band)
      // The same animated videos can be rendered from the take on export.
      // Avoid two concurrent VP8 encoders during video playback and live accompaniment.
      if (
        mode === 'record' &&
        !this.coach.run?.check &&
        !androidApp &&
        !band &&
        (!this.pitchBackground || this.pitchBackground.image) &&
        !constrainedCapture()
      )
        recordMovies(this)
      void this.lock()
      this.tick()
    } catch (e) {
      if (startingInput && id === this.requestId) {
        this.microphoneDenied =
          (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) ||
          (androidApp && String(e).includes('마이크 권한'))
        if (mode === 'record' && !this.mode && !this.modal && !this.screenLocked) retry = this.coach.run?.log
      }
      this.stop()
      if (startingInput && this.microphoneDenied) {
        if (retry?.returnTo !== 'JP') this.notify(ui('마이크 권한을 허용해 주세요.'))
      } else
        this.error(
          e instanceof DOMException ? Error(ui('입력 장치나 마이크 권한을 확인하세요.') + ' ' + e.name) : e,
        )
    } finally {
      this.waiting = false
      // A denied device request produces no take. Return to its originating
      // tool with the parent phrase still selected, unless the user left.
      if (retry?.returnTo && !this.modal && !this.screenLocked && !this.mode)
        this.coach.browse(retry.returnTo, retry.resume)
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
    const audience =
      this.coach.recital && this.mode === 'play' ? this.coach.privateCues.stageContext : undefined
    const ctx = audience ?? this.ctx!
    const previous = this.scheduled
    this.stopSources()
    this.start = this.time
    this.tailDeadline = undefined
    this.outputDelay = ctx.outputLatency || 0
    this.inputDelay = this.outputDelay + this.prefs.latency / 1000
    this.lastSample = 0
    this.monitorBase = 0
    this.lastEffect = 0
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
    const concert = this.coach.recital
    if (concert && this.mode === 'play' && this.loop) {
      const count = this.start <= this.loop[0] + 0.01 ? concert.plan.count : 0
      this.stageAudio = new StageTransport(
        ctx,
        this.song,
        this.loop,
        this.offset,
        concert,
        this.mix,
        this.gains,
        this.coach.privateCues,
        this.start,
        count,
      )
      this.nextClick = this.anchor = this.stageAudio.anchor
      return
    }
    const loopBed = this.mode === 'record' ? this.coach.run?.layerLoop : undefined
    if (loopBed?.length) {
      // One exact sample loop for preparation, one for the requested layer.
      // Capture shares the downbeat. No input is kept during preparation.
      const n = loopBed.length
      const loop = ctx.createBufferSource()
      const buffer = ctx.createBuffer(1, n, SR)
      buffer.getChannelData(0).set(loopBed)
      loop.buffer = buffer
      loop.loop = true
      loop.connect(ctx.destination)
      this.nextClick = ctx.currentTime + playbackLead
      this.anchor = this.nextClick + (skipLead ? 0 : n / SR)
      this.end = this.start + n / SR
      loop.start(this.nextClick)
      loop.stop(this.anchor + n / SR)
      this.sources.push(loop)
      this.nextClick = this.anchor
      this.live!.start(this.song.student!, this.anchor)
      return
    }
    const lead =
      !skipLead && this.mode === 'record' && (this.song.backing || this.coach.run?.punch)
        ? Math.min(this.start, ((this.coach.run?.preRoll ?? 0) * 60) / this.prefs.bpm)
        : 0
    const word =
      !skipLead && this.mode === 'record' && this.coach.run?.role !== '실전'
        ? this.coach.run?.wordCue
        : undefined
    const early = word ? clamp(word.before, 0, 15) : 0
    // Starting each source as it is copied can put later stems in the past
    // on long songs. Prepare the whole group before choosing its audio epoch.
    const prepared: { source: AudioBufferSourceNode; delay: number }[] = []
    const launch = () => {
      const beats = (count * 60) / this.prefs.bpm
      this.anchor = ctx.currentTime + playbackLead + Math.max(lead, early, beats)
      this.nextClick = this.anchor - beats
      const stop = this.anchor + (this.end - this.start)
      for (const { source, delay } of prepared) {
        source.start(this.anchor + delay)
        retainSource(this.sources, source)
        if (Number.isFinite(stop)) source.stop(stop)
      }
      if (this.liveOn) this.live!.start(this.song.student!, this.anchor)
    }
    // The cue has its own monitor-only output. Its last sample is before
    // the live capture epoch. It cannot enter the saved tracks or mix.
    if (word?.samples.length && early > 0.005) {
      const n = Math.min(word.samples.length, Math.floor((early - 0.004) * SR))
      const hint = ctx.createBufferSource(),
        gain = ctx.createGain()
      const cue = ctx.createBuffer(1, n, SR)
      const channel = cue.getChannelData(0)
      channel.set(word.samples.subarray(0, n))
      for (let j = 0; j < Math.min(n, 220); j++) channel[n - 1 - j] *= j / 220
      hint.buffer = cue
      gain.gain.value = 0.68
      hint.connect(gain).connect(ctx.destination)
      prepared.push({ source: hint, delay: -early })
    }
    if (this.tractMonitor) return launch()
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
        gain.gain.value = this.conducting?.replay && key === 'guide' ? 1 : (this.mix[key] ?? 0)
        gain.connect(ctx.destination)
        this.gains[key] = gain
      }
      return launch()
    }
    const add = (data: Float32Array | undefined, name: Mix, start = 0, volume = this.mix[name] ?? 0) => {
      if (!data) return
      const prefix =
        name === 'backing' || name === 'bgv' || (name === 'student' && this.coach.run?.punch)
          ? Math.round(lead * SR)
          : 0
      const pos = Math.round((this.start - start) * SR) - prefix
      const from = Math.max(0, pos)
      const to = Math.min(data.length, Math.round((this.end - start) * SR))
      if (to <= from) return
      const gain = ctx.createGain()
      gain.gain.value = volume
      gain.connect(ctx.destination)
      if (!this.audition) this.gains[name] = gain
      const dry = name === 'reverb' ? this.song.guide?.samples : undefined
      const delay = (from - pos - prefix) / SR
      prepared.push(
        this.scheduled.prepare(ctx, { data, from, to, dry, gain, delay }, previous, document.hidden),
      )
    }
    const addGuide = (track: Track | undefined, volume?: number, reverb?: number) => {
      add(track?.samples, 'guide', track?.start, volume)
      if (track && track === this.song.guide && (this.audition || !this.coach.run?.silentGuide)) {
        add(this.song.duet?.samples, 'duet', track.start, volume)
        add(this.song.wetGuide, 'reverb', track.start, reverb)
      }
    }
    const punch = this.coach.run?.punch
    if (punch && lead && this.mode === 'record') {
      add(
        punch.samples.subarray(0, Math.max(0, Math.floor((this.start - punch.start) * SR))),
        'student',
        punch.start,
        1,
      )
    }
    if (this.audition) {
      if (this.filtered) {
        add(this.filtered.samples, 'student', this.filtered.range[0], 1)
        return launch()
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
        addGuide(demo, 1)
      }
      if (this.audition === 'reference') addGuide(track, 1)
      if (this.audition === 'student') add(this.song.student?.samples, 'student', this.song.student?.start, 1)
      if (this.audition === 'original') {
        addGuide(this.song.guide, 1, 1)
        add(this.song.bgv, 'bgv', this.song.guide?.start, 1)
        add(this.song.backing, 'backing', 0, 1)
      }
      if (this.audition === 'bed') {
        add(this.song.bgv, 'bgv', this.song.guide?.start)
        add(this.song.backing, 'backing', this.offset, 1)
      }
      return launch()
    }
    addGuide(this.song.guide)
    add(this.song.bgv, 'bgv', this.song.guide?.start)
    add(this.song.backing, 'backing', this.offset)
    if (this.coach.layer && !this.coach.run?.stage)
      add(this.coach.layer.samples, 'student', this.coach.layer.start, this.coach.layerGain)
    if (!this.liveOn) add(this.song.student?.samples, 'student', this.song.student?.start)
    launch()
  }
  tick = () => {
    if (!this.mode) return
    const ctx = this.stageAudio?.clock ?? this.ctx!,
      now = ctx.currentTime
    this.scheduled.ahead(ctx, this.anchor, this.anchor + this.end - this.start, this.sources)
    const move = this.stageAudio?.tick(now, this.outputDelay)
    if (move) {
      if (move.wait) {
        const show = this.coach.recital!
        this.stop()
        void this.coach.concert(show.index + 1, show.cached, show.safe)
        return
      }
      this.anchor = move.when
      this.start = move.target
      this.nextClick = move.when
    }
    const countBefore = this.countIn
    this.countIn = Math.max(
      0,
      Math.ceil(((this.anchor - now - 0.04) * (this.stageAudio?.bpm ?? this.prefs.bpm)) / 60),
    )
    if (
      this.countIn &&
      countBefore !== this.countIn &&
      this.coach.book.vibration &&
      typeof navigator.vibrate === 'function'
    )
      navigator.vibrate(35)
    this.time = this.start + Math.max(0, now - this.anchor - this.outputDelay)
    this.accompaniment?.tick(now, this.anchor, this.student)
    const follow = this.coach.run?.follow
    const stream = this.conducting ?? follow
    if (stream && !follow?.finished) {
      this.conducting?.steer(this.mix.guide)
      const from = stream.render(now - this.anchor + (this.conducting ? 0.115 : 0.18))
      const to = this.conducting ? stream.head : Math.min(stream.head, Math.round(this.duration * SR))
      if (this.conducting) this.time = this.conducting.at(now - this.anchor - this.outputDelay)
      else this.end = this.duration
      if (to > from) {
        const group = stream.channels.map(({ key, output }) => {
          const src = ctx.createBufferSource()
          src.buffer = ctx.createBuffer(1, to - from, SR)
          const dry = key === 'reverb' ? stream.channels.find((c) => c.key === 'guide')?.output : undefined
          copyStem(src.buffer.getChannelData(0), output, this.conducting ? 0 : from, dry)
          src.connect(this.gains[key]!)
          return src
        })
        // A late block must skip the same samples on every channel.
        const when = this.anchor + from / SR
        const missed = Math.max(0, Math.ceil((ctx.currentTime + 0.005 - when) * SR))
        for (const src of group) {
          if (missed >= to - from) {
            src.disconnect()
            continue
          }
          src.start(when + missed / SR, missed / SR)
          retainSource(this.sources, src)
        }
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
    while (!this.stageAudio && this.nextClick < now + 0.1) {
      if (
        this.nextClick < this.anchor - 0.001 ||
        (this.prefs.metronome &&
          !this.tractMonitor &&
          !this.coach.run?.layerLoop &&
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
        if (this.coach.book.silentCount && this.nextClick < this.anchor - 0.001) {
          this.nextClick += 60 / this.prefs.bpm
          continue
        }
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
        const recital = this.coach.recital
        this.stop(true)
        if (recital) this.coach.afterSong(recital.index)
        return
      }
    }
    if (
      this.coach.humming &&
      this.mode === 'listen' &&
      this.song.student &&
      this.coach.humming.round.update(this.song.student.frames, this.prefs.a4)
    ) {
      this.stop()
      return
    }
    this.publish()
    this.timer = window.setTimeout(this.tick, 28)
  }
  queueStage(action?: StageAction) {
    if (!this.coach.recital || !this.stageAudio || this.mode !== 'play') return false
    const done = action ? this.stageAudio.queue(action) : this.stageAudio.cancel()
    this.emit()
    return done
  }
  stopSources() {
    this.stageAudio?.close()
    this.stageAudio = undefined
    this.scheduled = new PlaybackBuffers()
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
    const startedRun = this.coach.run
    const recovery = this.recovery
    this.recovery = undefined
    this.armedLead = undefined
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
    // After a one-cue audition, leave Repeat on the sound just heard.
    if (natural) this.filtered?.onEnd?.()
    if (natural && this.filtered?.rewind) this.time = this.filtered.range[0]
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
    this.accompaniment?.stop()
    this.accompaniment = undefined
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
    const meter = this.coach.holdMeter
    const results =
      meter && wasLive && this.song.student?.frames.length
        ? heldTime(
            this.song.student.frames,
            meter.goal,
            this.prefs.a4,
            this.prefs.gate,
            !!this.captured?.input?.agc,
          )
        : undefined
    const restoreMonitor = this.endMonitor
    this.endMonitor = undefined
    restoreMonitor?.()
    if (meter) {
      this.coach.holdMeter = undefined
      meter.finish(results)
      return
    }
    if (this.coach.humming) {
      const hummed = this.coach.humming
      this.coach.humming = undefined
      // Monitoring only. Release capture and return to the unchanged phrase.
      hummed.finish(wasLive && this.head >= SR * 0.2)
      return
    }
    if (restoreMonitor) {
      this.emit()
      return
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
      if (tr.effectReturn) tr.effectReturn = finishCapture(tr.effectReturn, this.head)
      if (this.free) this.song.duration = tr.samples.length / SR
      if (this.head < SR * 0.2) {
        if (recovery) void recovery.finish(true).catch(this.error)
        this.song.student = undefined
        this.notify('녹음된 소리가 너무 짧습니다.')
      } else if (recording) {
        this.time = tr.start
        recovery?.append(tr, this.head, true)
        saved = this.save()
        if (recovery)
          void saved
            .then((ok) => recovery.finish(ok))
            .then(() => this.checkRecovery())
            .catch(this.error)
        const taken = this.current
        if (taken)
          void saved.then((ok) => {
            if (ok) this.coach.recorded(startedRun, taken)
          })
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
      const video = previous?.state !== 'saved' ? this.pitchBackground : undefined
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
          hasReverb: !!song.wetGuide,
          hasDuet: !!song.duet,
          hasBgv: !!song.bgv,
          hasBacking: !!song.backing,
          bedName: song.bedName,
          separated: song.separated,
          lyrics: song.lyrics,
          sheet: song.sheet,
          pulse: song.pulse,
          groove: song.groove,
          follow: song.follow,
          mix: {
            guide: this.mix.guide,
            backing: this.mix.backing,
            duet: song.duet ? (this.mix.duet ?? 0) : undefined,
            bgv: song.bgv ? (this.mix.bgv ?? 0) : undefined,
            reverb: song.wetGuide ? (this.mix.reverb ?? 0) : undefined,
          },
          offset: this.offset,
          tempo: this.tempo,
          key: this.key,
          backingKey: this.backingKey,
        },
        audio || previous?.state !== 'saved' ? song : undefined,
        this.raw,
      )
      const videoFailed = video && !(await saveSongBackground(entry.id, video))
      if (this.library === entry) {
        this.library = { id: entry.id, state: 'saved' }
        if (videoFailed) this.notify(videoStorageWarning)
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
        const { info, song, original, video } = await readSong(id, true)
        if (signal.aborted || info.profile !== this.prefs.profile) return
        this.reset(song)
        this.pitchBackground = video
        if (video?.image) this.showBackground = true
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
        range:
          this.coach.run?.adaptive && !this.free
            ? ([...this.captured.range] as Segment)
            : ([track.start, Math.min(this.duration, track.start + track.samples.length / SR)] as Segment),
      })
    if (track.parts?.length) conditions = { ...(conditions ?? this.importedConditions(track)), mixed: true }
    const edits = prev?.edits ?? []
    const a = conditions?.a4 ?? this.prefs.a4
    const recorded = corrected(track.frames, edits, false, a),
      guide = corrected(this.song.guide?.frames ?? [], edits, true, a)
    const evaluation =
      conditions && !conditions.mixed
        ? evaluateForHistory(recorded, guide, conditions.range, conditions, edits)
        : undefined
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
      taskId: prev?.taskId ?? (this.coach.run?.groupPart ? undefined : this.coach.taskId),
      title: this.song.name,
      profile: this.prefs.profile,
      created: update && this.current ? this.current.created : Date.now(),
      voicedSeconds: conditions?.mixed
        ? undefined
        : Math.min(
            track.samples.length / SR,
            track.frames.reduce(
              (n, f) => (f.hz > 0 && !f.harmonic && (f.confidence ?? 1) >= 0.5 ? n + 1 : n),
              0,
            ) * 0.016,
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
    if (
      evaluation &&
      conditions?.intent !== '낭독 재현' &&
      conditions?.intent !== '가창 표현' &&
      summary.role !== '낭독'
    )
      summary.observation = evaluation.summary
    if (summary.role === '낭독' || conditions?.intent === '낭독 재현' || conditions?.intent === '가창 표현') {
      summary.match = null
      summary.coverage = null
    }
    const observeOnly = conditions?.intent === '무성' || conditions?.intent === '레이어'
    if (conditions?.mixed || observeOnly) {
      if (observeOnly) {
        summary.observation = undefined
        summary.voicedSeconds = undefined
      }
      summary.match = null
      summary.coverage = null
      summary.low = Infinity
      summary.high = -Infinity
    }
    if (
      drillIndex(this.song) === 5 ||
      conditions?.criteria?.mode === 'rhythm' ||
      (conditions?.intent && conditions.intent !== '따라 부르기')
    )
      summary.match = null
    this.current = summary
    try {
      await persist({ song: this.song, summary })
      await this.sync()
      if (this.current === summary) this.notify(savedTakeNotice)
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
  async recall(summary: Summary, compare = false, resume = false, prepared?: Song) {
    try {
      const song = prepared ?? (await read(summary.id))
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
      if (song.backing && summary.conditions?.bed === bedVersion(song.backing)) {
        this.recordedBacking.set(song.backing, {
          source: summary.conditions.sourceBed,
          cents: summary.conditions.cents ?? 0,
          rate: summary.conditions.rate ?? 1,
        })
      }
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
  audioFile(type: 'mix' | 'student' | 'guide' | 'duet' | 'backing') {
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
          : this.song[type === 'mix' ? 'student' : type]?.samples
    if (!data) throw Error('내보낼 오디오가 없습니다.')
    return wave(data)
  }
}
