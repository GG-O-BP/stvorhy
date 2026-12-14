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
} from './audio/core.ts'
import { exercise } from './audio/exercises.ts'
import {
  adjustBacking,
  analyze,
  decode,
  mono,
  readYoutube,
  recognizeLyrics,
  type AudioSource,
  type Download,
  type Status,
} from './audio/io.ts'
import { LiveAnalysis } from './audio/live.ts'
import { androidApp, AndroidInput } from './audio/android.ts'
import { mix, wave } from './audio/mix.ts'
import { readSong, removeSong, saveSong, songDuration, type Original, type SongInfo } from './library.ts'
import { list, read, persist, annotate, score, remove, type Note, type Summary } from './history.ts'

export type Modal =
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
type Audition = 'reference' | 'student' | 'original' | 'bed'
type Mode = 'play' | 'listen' | 'record'
type Mix = 'guide' | 'backing' | 'student'
function backingName(source: AudioSource) {
  return source instanceof File ? source.name : 'YouTube 반주'
}
function preference<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
const defaults = {
  a4: 440,
  gate: -55,
  latency: 0,
  device: '',
  profile: '내 연습',
  profiles: ['내 연습'],
  metronome: false,
  bpm: 84,
  count: 0,
  stayAwake: true,
}
export class Studio {
  revision = 0
  listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  emit = () => {
    this.revision++
    for (const fn of this.listeners) fn()
  }
  modal: Modal = null
  parentMenu: Modal = null
  song: Song = exercise(0, 60, 84, 1, true)
  raw?: Original
  library?: { id: string; state: 'saving' | 'saved' | 'failed' }
  mode?: Mode
  audition?: Audition
  time = 7.25
  zoom = window.innerWidth < 600 ? 7 : 14
  focus = false
  showLyrics = true
  expert = false
  prefs = preference('studio-v1', defaults)
  mix: Record<Mix, number> = { guide: 0.55, backing: 0.85, student: 1 }
  comparison?: Track
  loop?: Segment
  activeLoop = false
  tempo = 1
  key = 0
  offset = 0
  viewStart?: number
  stage?: Status
  abort?: AbortController
  toast = ''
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
  nextClick = 0
  outputDelay = 0
  inputDelay = 0
  lastSample = 0
  head = 0
  sources: AudioBufferSourceNode[] = []
  gains: Partial<Record<Mix, GainNode>> = {}
  wake?: WakeLockSentinel
  private timer = 0
  constructor() {
    void this.sync()
    window.addEventListener('pagehide', () => {
      this.stop()
      void this.ctx?.suspend()
    })
    document.addEventListener('visibilitychange', () => {
      // Android also hides the WebView while asking for microphone permission.
      if (document.hidden && this.liveOn && this.androidInput) this.stop()
      if (this.mode && document.visibilityState === 'visible') void this.lock()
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
    if (this.modal === 'mixer' && this.library && m !== 'mixer') void this.keepSong()
    this.parentMenu =
      (this.modal === 'library' && (m === 'profiles' || m === 'import')) ||
      (this.modal === 'records' && m === 'profiles')
        ? this.modal
        : null
    this.modal = m
    this.emit()
  }
  notify = (message: string) => {
    this.toast = message
    this.emit()
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(() => {
      this.toast = ''
      this.emit()
    }, 4600)
  }
  error = (err: unknown) => this.notify(err instanceof Error ? err.message : String(err))
  set(p: Partial<typeof defaults>) {
    this.prefs = { ...this.prefs, ...p }
    localStorage.setItem('studio-v1', JSON.stringify(this.prefs))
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
  reset(song: Song) {
    this.stop()
    this.current = undefined
    this.notes = []
    this.goal = ''
    this.comparison = undefined
    this.activeLoop = false
    this.loop = undefined
    this.tempo = 1
    this.key = 0
    this.offset = 0
    this.viewStart = undefined
    this.song = song
    this.library = undefined
    this.showLyrics = true
    this.time = 0
    this.zoom = song.lyrics ? (window.innerWidth < 600 ? 4 : 8) : window.innerWidth < 600 ? 7 : 14
    this.raw = undefined
    this.mix = { guide: song.guide ? (song.student ? 0 : 0.65) : 0, backing: 0.85, student: 1 }
    this.open(null)
  }
  async task(job: (signal: AbortSignal) => Promise<void>, stage: string) {
    if (this.stage || this.waiting) return
    this.stop()
    const controller = (this.abort = new AbortController())
    this.stage = { stage, progress: 0 }
    // Keep the import form mounted while busy so a retry retains both inputs.
    if (this.modal === 'import') this.emit()
    else this.open(null)
    try {
      await job(controller.signal)
      if (this.modal === 'import' && !controller.signal.aborted) this.open(null)
    } catch (e) {
      if (!controller.signal.aborted) {
        controller.abort()
        this.error(e)
      }
    } finally {
      this.stage = undefined
      this.abort = undefined
      this.emit()
    }
  }
  progress = (status: Status) => {
    this.stage = status
    this.emit()
  }
  async load(
    source: AudioSource,
    mode: 'split' | 'solo' | 'student' | 'bed',
    bed?: AudioSource,
    language?: LyricLanguage,
  ) {
    const file = source instanceof File ? source : undefined
    await this.task(
      async (signal) => {
        const downloads: (Download & { name: string })[] = []
        const fetchTrack = async (input: AudioSource, name: string) => {
          if (input instanceof File) return input
          const item = { name, stage: '연결 중', percent: 0 }
          downloads.push(item)
          const update = (state: Download) => {
            if (signal.aborted) return
            Object.assign(item, state)
            this.progress({ stage: 'YouTube 오디오 가져오기', progress: 0, downloads })
          }
          update(item)
          try {
            const bytes = await readYoutube(input.videoId, signal, update)
            update({ stage: '완료', percent: 100 })
            return bytes
          } catch (e) {
            throw Error(name + ' · ' + (e instanceof Error ? e.message : String(e)))
          }
        }
        const [data, bedData] = await Promise.all([
          fetchTrack(source, mode === 'bed' ? '반주' : mode === 'student' ? '수강생' : '원곡'),
          bed && fetchTrack(bed, '반주'),
        ])
        signal.throwIfAborted()
        this.progress({ stage: '오디오 디코딩', progress: 0 })
        if (mode === 'bed') {
          const backing = await mono(data, signal)
          if (signal.aborted) return
          const name = backingName(source)
          if (this.song.guide && !this.demo) {
            const adjusted =
              this.raw && (await adjustBacking(backing, this.tempo, this.key, signal, this.progress))
            signal.throwIfAborted()
            this.song.backing = adjusted?.backing ?? backing
            this.song.bedName = name
            this.song.separated = false
            if (this.raw) this.raw.backing = backing
            this.offset = 0
          } else
            this.reset({
              name,
              kind: '반주',
              duration: backing.length / SR,
              backing,
              bedName: name,
            })
          await this.keepSong(true)
          return
        }
        const { left, right } = await decode(data, signal)
        const result = await analyze(left, right, mode, this.prefs.gate, signal, this.progress, this.notify)
        const track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
        if (mode === 'student') {
          this.song.student = track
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
        if (bedData) this.progress({ stage: '반주 준비', progress: 0 })
        const backing = bedData ? await mono(bedData, signal) : result.backing
        let lyrics: Song['lyrics']
        let warning = ''
        if (language) {
          try {
            lyrics = await recognizeLyrics(track.samples, language, signal, this.progress)
          } catch (e) {
            warning = e instanceof Error ? e.message : String(e)
          }
        }
        if (signal.aborted) return
        this.reset({
          name: file?.name.replace(/\.[^.]+$/, '') ?? 'YouTube 보컬',
          kind: file ? '내 파일' : 'YouTube',
          duration: result.guide.length / SR,
          guide: track,
          lyrics,
          backing,
          separated: mode === 'split' && !bed,
          bedName: bed ? backingName(bed) : backing ? '분리한 반주' : undefined,
        })
        if (backing) {
          this.mix.guide = 0
          if (!warning) this.notify('반주만 재생합니다. 믹서에서 가이드를 켤 수 있어요.')
        }
        if (warning) this.notify(warning)
        await this.keepSong(true)
      },
      file ? '파일 읽기' : mode === 'bed' ? 'YouTube 반주 가져오기' : 'YouTube 오디오 가져오기',
    )
  }
  async updateLyrics(lyrics: Song['lyrics']) {
    if (!this.song.lyrics && lyrics) this.zoom = Math.min(this.zoom, window.innerWidth < 600 ? 4 : 8)
    this.song.lyrics = lyrics
    this.showLyrics = true
    this.open(null)
    if (this.library) await this.keepSong()
    if (this.current) await this.save(true)
  }
  async transcribe(language: LyricLanguage) {
    const guide = this.song.guide
    if (!guide || this.liveOn) return
    await this.task(async (signal) => {
      const lyrics = await recognizeLyrics(guide.samples, language, signal, this.progress)
      if (!signal.aborted) await this.updateLyrics(lyrics)
    }, '한글 발음 준비')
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
  async change(tempo: number, key: number) {
    const guide = this.song.guide
    if (!guide && !this.song.backing) return
    await this.task(async (signal) => {
      const raw = this.raw ?? { guide: guide?.samples, backing: this.song.backing }
      let track: Track | undefined, backing: Float32Array | undefined
      if (guide && raw.guide) {
        const pitch = guide.pitch ?? pitchFromFrames(guide.frames, this.tempo, this.key)
        const result = await analyze(
          raw.guide.slice(),
          undefined,
          { tempo, key, bed: raw.backing, pitch },
          this.prefs.gate,
          signal,
          this.progress,
          this.notify,
        )
        track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
        backing = result.backing
      } else if (!guide && raw.backing) {
        backing = (await adjustBacking(raw.backing, tempo, key, signal, this.progress)).backing
      } else throw Error('곡의 원본 오디오를 찾을 수 없습니다.')
      const factor = this.tempo / tempo
      this.notes = this.notes.map((note) => ({ ...note, t: note.t * factor }))
      this.offset *= factor
      this.raw = tempo === 1 && key === 0 ? undefined : raw
      this.song = {
        ...this.song,
        student: undefined,
        lyrics: this.song.lyrics && {
          ...this.song.lyrics,
          cues: this.song.lyrics.cues.map((cue) => ({ ...cue, t: cue.t * factor })),
        },
        guide: track,
        backing,
        duration: (track?.samples.length ?? backing!.length) / SR,
      }
      this.time = clamp(this.time * factor, 0, this.duration)
      this.tempo = tempo
      this.key = key
      this.current = undefined
      this.comparison = undefined
      this.activeLoop = false
      this.loop = undefined
      this.viewStart = undefined
      if (this.library) await this.keepSong(true)
    }, '재생 준비')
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
    if (this.liveOn) return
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
    this.mix[id] = n
    if (this.gains[id]) this.gains[id]!.gain.setTargetAtTime(n, this.ctx!.currentTime, 0.01)
    this.emit()
  }
  play = (mode: Mode = 'play') => {
    if (this.waiting || this.stage) return
    if (this.mode) {
      const stop = this.mode === mode || mode === 'play' || this.mode === 'record'
      this.stop()
      if (stop) return
    }
    if (mode === 'play' && !this.song.backing && !this.song.student && !this.song.guide) {
      this.notify('마이크나 녹음 버튼으로 자유 연습을 시작하세요.')
      return
    }
    void this.begin(mode)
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
    const source = (this.source = ctx.createMediaStreamSource(stream))
    stream.getAudioTracks()[0].onended = () => {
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
      input.port.onmessage = ({ data }) => this.capture(data.pcm, data.end)
    } catch {
      const input = (this.input = ctx.createScriptProcessor(1024, 1, 1))
      input.onaudioprocess = (e) => this.capture(e.inputBuffer.getChannelData(0), ctx.currentTime)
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
    const finish = Math.min(Math.ceil(t * SR), Math.floor((this.end - this.start) * SR))
    const start = Math.max(0, Math.ceil((t - pcm.length / rate) * SR))
    const track = this.song.student
    if (finish > track.samples.length) {
      const grown = new Float32Array(Math.max(finish + 10 * SR, Math.round(track.samples.length * 1.45)))
      grown.set(track.samples)
      track.samples = grown
    }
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
    if (mode !== 'play') this.toast = ''
    this.waiting = true
    this.emit()
    try {
      if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' })
      await this.ctx.resume()
      if (mode !== 'play') await this.microphone()
      if (
        this.time >= this.duration - 0.03 ||
        (!this.current && this.song.kind === '예시' && this.time === 7.25)
      )
        this.time = 0
      if (this.free && mode !== 'play') {
        this.time = 0
        this.song.duration = 0
        this.loop = undefined
        this.activeLoop = false
      }
      if (
        this.activeLoop &&
        this.loop &&
        (this.time < this.loop[0] || this.time >= this.loop[1] - 0.015 || mode !== 'play')
      )
        this.time = this.loop[0]
      if (mode !== 'play') {
        this.comparison = undefined
        if (this.song.kind === '예시') this.song.kind = '트레이닝'
        this.current = undefined
        this.head = 0
        this.song.student = { start: this.time, samples: new Float32Array(10 * SR), frames: [] }
      }
      this.mode = mode
      if (!this.activeLoop) this.viewStart = undefined
      this.schedule(mode === 'record' ? this.prefs.count : 0)
      void this.lock()
      this.tick()
    } catch (e) {
      this.stop()
      this.error(e instanceof DOMException ? Error('입력 장치나 마이크 권한을 확인하세요. ' + e.name) : e)
    } finally {
      this.waiting = false
      this.emit()
    }
  }
  schedule(count: number) {
    const ctx = this.ctx!
    this.stopSources()
    this.start = this.time
    this.outputDelay = ctx.outputLatency || 0
    this.inputDelay = this.outputDelay + this.prefs.latency / 1000
    this.lastSample = 0
    this.end =
      this.free && this.liveOn ? Infinity : this.activeLoop && this.loop ? this.loop[1] : this.duration
    this.nextClick = ctx.currentTime + 0.035
    this.anchor = this.nextClick + (count * 60) / this.prefs.bpm
    if (this.liveOn) this.live!.start(this.song.student!, this.anchor)
    const add = (data: Float32Array | undefined, name: Mix, start = 0, volume = this.mix[name]) => {
      if (!data) return
      const pos = this.start - start
      if (pos >= data.length / SR || start >= this.end) return
      const gain = ctx.createGain()
      gain.gain.value = volume
      gain.connect(ctx.destination)
      if (!this.audition) this.gains[name] = gain
      const s = ctx.createBufferSource()
      const from = Math.max(0, Math.floor(pos * SR))
      const to = Math.min(data.length, Math.ceil((this.end - start) * SR))
      if (to <= from) return
      s.buffer = ctx.createBuffer(1, to - from, SR)
      s.buffer.getChannelData(0).set(data.subarray(from, to))
      s.connect(gain)
      const when = this.anchor + Math.max(0, -pos)
      s.start(when)
      if (Number.isFinite(this.end)) s.stop(this.anchor + this.end - this.start)
      this.sources.push(s)
    }
    if (this.audition) {
      const track = this.comparison ?? this.song.guide
      if (this.audition === 'reference') add(track?.samples, 'guide', track?.start, 1)
      if (this.audition === 'student') add(this.song.student?.samples, 'student', this.song.student?.start, 1)
      if (this.audition === 'original') {
        add(this.song.guide?.samples, 'guide', 0, 1)
        add(this.song.backing, 'backing', 0, 1)
      }
      if (this.audition === 'bed') add(this.song.backing, 'backing', this.offset, 1)
      return
    }
    add(this.song.guide?.samples, 'guide')
    add(this.song.backing, 'backing', this.offset)
    if (!this.liveOn) add(this.song.student?.samples, 'student', this.song.student?.start)
  }
  tick = () => {
    if (!this.mode) return
    const ctx = this.ctx!,
      now = ctx.currentTime
    this.countIn = Math.max(0, Math.ceil(((this.anchor - now - 0.04) * this.prefs.bpm) / 60))
    this.time = this.start + Math.max(0, now - this.anchor - this.outputDelay)
    while (this.nextClick < now + 0.1) {
      if (this.nextClick < this.anchor - 0.001 || this.prefs.metronome) {
        const osc = ctx.createOscillator(),
          gain = ctx.createGain()
        osc.frequency.value = 970
        osc.connect(gain)
        gain.connect(ctx.destination)
        gain.gain.setValueAtTime(0.14, this.nextClick)
        gain.gain.exponentialRampToValueAtTime(0.001, this.nextClick + 0.055)
        osc.start(this.nextClick)
        osc.stop(this.nextClick + 0.06)
      }
      this.nextClick += 60 / this.prefs.bpm
    }
    if (this.time >= this.end) {
      this.time = this.end
      if (this.loop && this.activeLoop && this.mode !== 'record') {
        this.time = this.loop[0]
        if (this.liveOn) {
          this.head = 0
          this.song.student!.start = this.time
          this.song.student!.frames = []
          this.song.student!.samples.fill(0)
        }
        this.schedule(0)
      } else {
        this.stop()
        return
      }
    }
    this.emit()
    this.timer = window.setTimeout(this.tick, 28)
  }
  stopSources() {
    for (const s of this.sources) {
      try {
        s.stop()
        s.disconnect()
      } catch {}
    }
    this.sources = []
    this.gains = {}
  }
  stop() {
    clearTimeout(this.timer)
    const recording = this.mode === 'record',
      wasLive = this.liveOn
    this.mode = undefined
    this.audition = undefined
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
    if (wasLive && this.song.student) {
      const tr = this.song.student
      tr.samples = tr.samples.slice(0, this.head)
      if (this.free) this.song.duration = tr.samples.length / SR
      if (this.head < SR * 0.2) {
        this.song.student = undefined
        this.notify('녹음된 소리가 너무 짧습니다.')
      } else if (recording) {
        this.time = tr.start
        this.mix.guide = 0
        void this.save()
      }
    }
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
          name: song.name,
          kind: song.kind,
          duration: songDuration(song),
          hasGuide: !!song.guide,
          hasBacking: !!song.backing,
          bedName: song.bedName,
          separated: song.separated,
          lyrics: song.lyrics,
          mix: { guide: this.mix.guide, backing: this.mix.backing },
          offset: this.offset,
          tempo: this.tempo,
          key: this.key,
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
    await this.task(async (signal) => {
      const { info, song, original } = await readSong(id)
      if (signal.aborted || info.profile !== this.prefs.profile) return
      this.reset(song)
      this.library = { id, state: 'saved' }
      this.raw = original
      Object.assign(this.mix, info.mix)
      this.offset = info.offset
      this.tempo = info.tempo
      this.key = info.key
    }, '저장한 곡 열기')
  }
  async renameSong(info: SongInfo, name: string) {
    await saveSong({ ...info, name, updated: Date.now() })
    if (this.library?.id === info.id) this.song.name = name
    this.emit()
  }
  async deleteSong(id: string) {
    await removeSong(id)
    if (this.library?.id === id) this.library = undefined
    this.emit()
  }
  async save(update = false) {
    const track = this.song.student
    if (!track || this.liveOn) return
    const { low, high, match } = score(track.frames, this.song.guide?.frames, this.prefs.a4)
    const summary: Summary = {
      id: update && this.current ? this.current.id : crypto.randomUUID(),
      title: this.song.name,
      profile: this.prefs.profile,
      created: update && this.current ? this.current.created : Date.now(),
      seconds: track.samples.length / SR,
      low,
      high,
      match,
      notes: [...this.notes],
      goal: this.goal,
      offset: this.offset,
      mix: { ...this.mix },
    }
    this.current = summary
    try {
      await persist({ song: this.song, summary })
      await this.sync()
      if (this.current === summary) this.notify('레슨 기록에 저장했습니다.')
    } catch {
      if (this.current === summary) this.current = undefined
      this.notify('기기 저장 공간이 부족합니다. WAV로 내보내세요.')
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
  async recall(summary: Summary, compare = false) {
    try {
      const song = await read(summary.id)
      if (compare) {
        this.comparison = song.student
        this.open(null)
        return
      }
      // Lesson history holds the audio as heard while recording, without
      // the library's original PCM. Use its matching contour for later edits.
      if (song.guide?.pitch) song.guide.pitch = pitchFromFrames(song.guide.frames)
      this.reset(song)
      this.current = summary
      this.notes = summary.notes
      this.goal = summary.goal
      this.offset = summary.offset ?? 0
      if (summary.mix) this.mix = { ...summary.mix }
      this.time = song.student?.start ?? 0
      this.emit()
    } catch (e) {
      this.error(e)
    }
  }
  async delete(id: string) {
    await remove(id)
    if (id === this.current?.id) this.current = undefined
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
