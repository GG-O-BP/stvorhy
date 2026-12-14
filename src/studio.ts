import { at, clamp, SR, type Segment, type Song, type Track, type Example } from './audio/core.ts'
import { exercise } from './audio/exercises.ts'
import { analyze, decode, mono, readSource, type AudioSource, type Status } from './audio/io.ts'
import { mix, wave } from './audio/mix.ts'
import { list, read, persist, annotate, score, remove, type Note, type Summary } from './history.ts'

export type Modal =
  | 'import'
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
  song: Song = exercise(0, 60, 84, 1, true)
  raw?: Song
  mode?: Mode
  audition?: Audition
  time = 7.25
  zoom = window.innerWidth < 600 ? 7 : 14
  focus = false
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
  source?: MediaStreamAudioSourceNode
  input?: AudioWorkletNode | ScriptProcessorNode
  workletLoaded = false
  live?: Worker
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
    this.time = 0
    this.zoom = window.innerWidth < 600 ? 7 : 14
    this.raw = undefined
    this.mix = { guide: song.guide ? (song.student ? 0 : 0.65) : 0, backing: 0.85, student: 1 }
    this.open(null)
  }
  async task(job: (signal: AbortSignal) => Promise<void>, stage: string) {
    if (this.stage || this.waiting) return
    this.stop()
    const controller = (this.abort = new AbortController())
    this.stage = { stage, progress: 0 }
    this.open(null)
    try {
      await job(controller.signal)
    } catch (e) {
      if (!controller.signal.aborted) this.error(e)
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
  async load(source: AudioSource, mode: 'split' | 'solo' | 'student' | 'bed', bed?: AudioSource) {
    const file = source instanceof File ? source : undefined
    await this.task(
      async (signal) => {
        const data = await readSource(source, signal)
        signal.throwIfAborted()
        if (mode === 'bed') {
          const backing = await mono(data, signal)
          if (signal.aborted) return
          const name = backingName(source)
          if (this.song.guide) {
            this.song.backing = backing
            this.song.bedName = name
            this.song.separated = false
            this.raw = undefined
            this.offset = 0
          } else
            this.reset({
              name,
              kind: '반주',
              duration: backing.length / SR,
              backing,
              bedName: name,
            })
          return
        }
        // Check both downloads before starting the expensive vocal analysis.
        let bedData: File | ArrayBuffer | undefined
        if (bed) {
          this.progress({
            stage: bed instanceof File ? '반주 파일 읽기' : 'YouTube 반주 가져오기',
            progress: 0,
          })
          bedData = await readSource(bed, signal)
          signal.throwIfAborted()
          this.progress({ stage: '오디오 디코딩', progress: 0 })
        }
        const { left, right } = await decode(data, signal)
        const result = await analyze(
          left,
          right,
          mode === 'split',
          this.prefs.gate,
          signal,
          this.progress,
          this.notify,
        )
        const track = { samples: result.guide, frames: result.frames, start: 0 }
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
        if (signal.aborted) return
        this.reset({
          name: file?.name.replace(/\.[^.]+$/, '') ?? 'YouTube 보컬',
          kind: file ? '내 파일' : 'YouTube',
          duration: result.guide.length / SR,
          guide: track,
          backing,
          separated: mode === 'split' && !bed,
          bedName: bed ? backingName(bed) : backing ? '분리한 반주' : undefined,
        })
        if (backing) {
          this.mix.guide = 0
          this.notify('반주만 재생합니다. 믹서에서 가이드를 켤 수 있어요.')
        }
      },
      file ? '파일 읽기' : mode === 'bed' ? 'YouTube 반주 가져오기' : 'YouTube 오디오 가져오기',
    )
  }
  async reanalyze() {
    const track = this.song.student
    if (!track || this.liveOn) return
    await this.task(async (signal) => {
      const result = await analyze(
        track.samples.slice(),
        undefined,
        false,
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
    if (!this.song.guide) return
    await this.task(async (signal) => {
      this.raw ??= { ...this.song, student: undefined }
      const raw = this.raw,
        guide = raw.guide!
      const result = await analyze(
        guide.samples.slice(),
        undefined,
        false,
        this.prefs.gate,
        signal,
        this.progress,
        this.notify,
        false,
        { tempo, key, bed: raw.backing },
      )
      const factor = this.tempo / tempo
      this.notes = this.notes.map((note) => ({ ...note, t: note.t * factor }))
      this.offset *= factor
      this.song = {
        ...raw,
        guide: { samples: result.guide, frames: result.frames, start: 0 },
        backing: result.backing,
        duration: result.guide.length / SR,
      }
      this.time = clamp(this.time * factor, 0, this.duration)
      this.tempo = tempo
      this.key = key
      this.current = undefined
      this.comparison = undefined
      this.activeLoop = false
      this.loop = undefined
      this.viewStart = undefined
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
    const worker = (this.live = new Worker(new URL('./audio/analyze.worker.ts', import.meta.url), {
      type: 'module',
    }))
    worker.onerror = () => this.notify('실시간 분석 작업을 확인해 주세요.')
    worker.onmessage = ({ data }) => {
      if (!this.liveOn || worker !== this.live) return
      if (data.run != null && data.run !== this.anchor) return
      const frames = this.song.student!.frames
      if (data.warning) this.notify(data.warning)
      if (data.frame && data.frame.t >= this.start && data.frame.t > (frames.at(-1)?.t ?? -1))
        frames.push(data.frame)
      for (const point of data.refined ?? []) {
        const match = at(frames, point.t)
        if (match && match.t === point.t) Object.assign(match, point)
      }
    }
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
  capture(pcm: Float32Array, end: number) {
    if (!this.liveOn || !this.song.student) return
    const rate = this.ctx!.sampleRate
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
    const chunk = track.samples.slice(Math.max(0, finish - Math.ceil(0.52 * SR)), finish)
    this.live!.postMessage(
      { live: true, run: this.anchor, pcm: chunk, rate: SR, t: t + this.start, gate: this.prefs.gate },
      [chunk.buffer],
    )
  }
  async begin(mode: Mode) {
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
      this.notify('레슨 기록에 저장했습니다.')
    } catch {
      this.current = undefined
      this.notify('기기 저장 공간이 부족합니다. WAV로 내보내세요.')
    }
  }
  async note(notes: Note[], goal = this.goal) {
    this.notes = notes
    this.goal = goal
    if (this.current) {
      this.current = { ...this.current, notes, goal }
      try {
        await annotate(this.current)
        await this.sync()
      } catch (e) {
        this.error(e)
      }
    }
    this.emit()
  }
  async recall(summary: Summary, compare = false) {
    try {
      const song = await read(summary.id)
      if (compare) {
        this.comparison = song.student
        this.open(null)
        return
      }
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
