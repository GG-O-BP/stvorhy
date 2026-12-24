import { freq, midi, type Frame } from './core.ts'
import { MrtInput, decodeMrt, mrtFrames, mrtLead, mrtRate, mrtEndpoint } from './mrt.ts'
import type { Nano } from './nanoAssets.ts'
import { androidStartup } from './modelStartup.ts'
import { PianoClock, type Chord, type PianoNote } from './nano.ts'
import type { Key } from '../i18n/index.ts'

export type Band = { model: Nano | 'q4' | 'q8'; role: number }
export const bandNames = {
  'nano-light': 'NanoMaestro RT Light',
  'nano-pro': 'NanoMaestro RT Pro',
  q4: 'MRT3 Q4_K_M',
  q8: 'MRT3 Q8_0',
}
const slow = '반주 생성이 늦어 중지했습니다. NanoMaestro RT Light를 사용해 보세요.'
const disconnected = '기기에서 MRT3 엔진을 실행한 뒤 다시 시도하세요.'
const pianoError = '피아노 모델을 열 수 없습니다. 모델 설치 상태를 확인하세요.'

// Monitor bus only. No connection to the input graph, saved stems or exports.
export class Accompaniment {
  private output: GainNode
  private sources = new Set<AudioScheduledSourceNode>()
  private worker?: Worker
  private socket?: WebSocket
  private watchdog?: number
  private input?: MrtInput
  private targets: number[] = []
  private pending = false
  private chord?: Chord
  private anchor?: number
  private frame?: Frame
  private clock = new PianoClock()
  private wave?: PeriodicWave
  private closed = false
  playing = false

  constructor(
    private ctx: AudioContext,
    readonly band: Band,
    private bpm: number,
    private a4: number,
    volume: number,
    private changed: (error?: Key) => void,
  ) {
    this.output = ctx.createGain()
    this.output.gain.value = volume
    this.output.connect(ctx.destination)
  }

  start() {
    const { model, role } = this.band
    if (model === 'q4' || model === 'q8') {
      try {
        const ws = (this.socket = new WebSocket(mrtEndpoint))
        ws.binaryType = 'arraybuffer'
        ws.onopen = () => ws.send(model + ' ' + role)
        ws.onmessage = ({ data }) => {
          if (this.closed) return
          if (!this.input && data === 'ready ' + model + ' 5') {
            clearTimeout(this.watchdog)
            this.input = new MrtInput()
          } else if (data instanceof ArrayBuffer) this.reply(data)
          else if (data === 'busy') this.fail('MRT3를 다른 연습에서 사용 중입니다.')
          else this.fail('선택한 MRT3 가중치와 코덱, 실행 장치를 확인하세요.')
        }
        ws.onclose = ws.onerror = () => this.fail(disconnected)
        this.watchdog = window.setTimeout(() => this.fail(disconnected), 90000)
      } catch {
        this.fail(disconnected)
      }
      return
    }
    try {
      // An Android stop during a local asset read must not tear down the
      // WebView stream. Only an unopened model can be adopted by a retry.
      const start = () => {
        const worker = new Worker(new URL('./nano.worker.ts', import.meta.url), { type: 'module' })
        worker.postMessage({ model })
        return { worker }
      }
      const worker = (this.worker = androidStartup ? androidStartup.open(model, start) : start().worker)
      worker.onerror = worker.onmessageerror = () => this.fail(pianoError)
      worker.onmessage = ({ data }: MessageEvent<Chord | 'ready' | null>) => {
        if (this.closed) return
        if (data === 'ready') {
          worker.postMessage({ bpm: this.bpm })
          return
        }
        clearTimeout(this.watchdog)
        if (!data) return this.fail(pianoError)
        this.chord = data
        this.pending = false
        // A dense run can have several positions within a single UI frame.
        // Once the count-in is locked, queue the sound on the audio clock
        // immediately and refill the same bounded lookahead from here.
        if (this.anchor != null) this.schedule(this.ctx.currentTime, this.anchor)
      }
      this.wave = this.ctx.createPeriodicWave(
        new Float32Array(8),
        new Float32Array([0, 1, 0.44, 0.22, 0.08, 0.04, 0.018, 0.012]),
      )
      this.pending = true
      this.watchdog = window.setTimeout(() => this.fail(pianoError), 30000)
    } catch {
      this.fail(pianoError)
    }
  }

  volume(level: number) {
    this.output.gain.setTargetAtTime(level, this.ctx.currentTime, 0.015)
  }

  private track(source: AudioScheduledSourceNode, envelope?: GainNode) {
    this.sources.add(source)
    source.onended = () => {
      this.sources.delete(source)
      source.disconnect()
      envelope?.disconnect()
    }
    if (!this.playing) {
      this.playing = true
      this.changed()
    }
  }

  private strike(note: PianoNote, when: number, unit: number) {
    const osc = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    const level = 0.026 + note.velocity * 0.016
    const hold = Math.min(3.5, note.duration * unit)
    const end = when + hold + 0.11
    osc.setPeriodicWave(this.wave!)
    osc.frequency.value = freq(note.pitch, this.a4)
    env.gain.setValueAtTime(0, when)
    env.gain.linearRampToValueAtTime(level, when + 0.006)
    env.gain.exponentialRampToValueAtTime(level * 0.52 * Math.exp(-1.1 * hold), when + hold)
    env.gain.exponentialRampToValueAtTime(0.00001, end)
    osc.connect(env).connect(this.output)
    this.track(osc, env)
    osc.start(when)
    osc.stop(end)
  }

  // Called by the studio clock. Keep just one request outstanding, even when
  // the count-in is skipped or the main thread is briefly occupied.
  tick(now: number, anchor: number, frame?: Frame) {
    // Studio lets the singer skip the count until the last 40 ms.
    if (!this.worker || this.closed) return
    this.anchor = now < anchor - 0.04 ? undefined : anchor
    this.frame = frame
    if (this.anchor != null && !this.pending) this.schedule(now, anchor)
  }

  private schedule(now: number, anchor: number) {
    const beat = 60 / this.bpm,
      unit = beat / 16
    try {
      if (this.chord) {
        const { notes, next } = this.chord
        const when = this.clock.place(now, anchor, beat, notes[0].tick, next)
        if (when == null) return this.fail(slow)
        for (const note of notes) this.strike(note, when, unit)
        this.chord = undefined
      }
      if (this.worker && this.clock.next < now + 0.46) {
        this.pending = true
        const frame = this.frame
        const vocal = frame?.hz && frame.clarity >= 0.75 ? midi(frame.hz, this.a4) : undefined
        this.watchdog = window.setTimeout(() => this.fail(slow), 5000)
        this.worker.postMessage({ vocal })
      }
    } catch {
      this.fail(pianoError)
    }
  }

  capture(pcm: Float32Array, end: number, rate: number, anchor: number) {
    if (!this.input || this.closed) return
    try {
      // Do not forward pre-roll or count-in audio.
      const length = Math.min(pcm.length, Math.floor((end - anchor) * rate))
      if (length <= 0) return
      this.input.push(pcm.subarray(pcm.length - length), end, rate, (bytes, time) => {
        if (this.targets.length >= 6) throw Error('MRT3 backlog')
        this.targets.push(time + mrtLead)
        this.socket!.send(bytes)
      })
    } catch {
      this.fail(slow)
    }
  }

  private reply(packet: ArrayBuffer) {
    const when = this.targets.shift()
    if (when == null || !this.input) return this.fail(disconnected)
    const offset = Math.max(0, this.ctx.currentTime - when)
    if (offset >= mrtFrames / mrtRate) return this.fail(slow)
    try {
      const source = this.ctx.createBufferSource()
      source.buffer = this.ctx.createBuffer(2, mrtFrames, mrtRate)
      decodeMrt(packet, source.buffer)
      source.connect(this.output)
      this.track(source)
      source.start(when + offset, offset)
    } catch {
      this.fail(disconnected)
    }
  }

  private fail(message: Key) {
    if (this.closed) return
    this.stop(false)
    this.changed(
      message === slow && this.band.model === 'nano-light'
        ? '반주 생성이 늦어 반주만 중지했습니다. 마이크 입력은 계속됩니다.'
        : message,
    )
  }

  stop(retryable = true) {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.watchdog)
    const { model } = this.band
    if (this.worker && androidStartup && (model === 'nano-light' || model === 'nano-pro'))
      androidStartup.release(model, this.worker, retryable)
    else this.worker?.terminate()
    this.worker = undefined
    this.socket?.close()
    this.input = undefined
    this.output.disconnect()
    for (const source of this.sources) {
      source.stop()
      source.disconnect()
    }
    this.sources.clear()
  }
}
