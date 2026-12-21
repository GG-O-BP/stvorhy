/// <reference lib="es2024.arraybuffer" />
import { at, SR, step, type AI, type Frame, type Track } from './core.ts'

const chunk = 10 * SR
const bytes = Float32Array.BYTES_PER_ELEMENT

// Commit only the first ten seconds. Bound the address space reservation
// for free practice, with ordinary growth still available past that point.
export function captureBuffer(seconds: number) {
  const limit = Math.floor(seconds * SR)
  if (limit > 0 && limit <= chunk) return new Float32Array(limit)
  if (limit > chunk && typeof ArrayBuffer.prototype.resize === 'function') {
    try {
      const maxByteLength = Math.min(limit, SR * 60 * 5) * bytes
      return new Float32Array(new ArrayBuffer(chunk * bytes, { maxByteLength }), 0, chunk)
    } catch {
      // A WebView can support resizing but lack enough virtual memory.
    }
  }
  return new Float32Array(chunk)
}

export function growCapture(samples: Float32Array, finish: number, limit: number) {
  const buffer = samples.buffer
  if (buffer instanceof ArrayBuffer && buffer.resizable && finish * bytes <= buffer.maxByteLength) {
    const length = Math.min(finish + chunk, buffer.maxByteLength / bytes)
    try {
      buffer.resize(length * bytes)
      // A new fixed-length view also invalidates waveform caches for the old extent.
      return new Float32Array(buffer, 0, length)
    } catch {
      // Fall back to an ordinary allocation below.
    }
  }
  const length = Math.min(limit, Math.max(finish + chunk, Math.round(samples.length * 1.45)))
  const grown = new Float32Array(length)
  grown.set(samples)
  return grown
}

// Only fixed, exact-length PCM belongs in history and exports.
export function finishCapture(samples: Float32Array, head: number) {
  if (head === samples.length && samples.buffer instanceof ArrayBuffer && !samples.buffer.resizable)
    return samples
  return samples.slice(0, head)
}

const lookahead = 11 * step
const windowSpan = 0.32
const inference = () => new Worker(new URL('./inference.worker.ts', import.meta.url), { type: 'module' })

// Take the newest eligible window first. If the model came back quickly,
// spend the interval between updates on older frames, even during a long note.
export function takePitchBatch(pending: Frame[], end: number, pitchAt: number) {
  const cutoff = end - lookahead
  let stop = pending.length
  while (stop && pending[stop - 1].t > cutoff) stop--
  if (!stop) return
  const elapsed = end - pitchAt
  if (elapsed < 0.1 && pending[0].t < cutoff - windowSpan) {
    let count = 1
    while (count < stop && pending[count].t - pending[0].t <= windowSpan) count++
    return pending.splice(0, count)
  }
  if (elapsed < 2 * step) return
  let first = stop - 1
  while (first && pending[stop - 1].t - pending[first - 1].t <= windowSpan) first--
  return pending.splice(first, stop - first)
}

// Keep at most one request in flight per model. The recorded track already
// holds the PCM, so a slow model only needs a bounded list of timestamps.
export class LiveAnalysis {
  private native?: MessagePort
  private beats?: Worker
  private beatReady = false
  private beatAt = -Infinity
  private beatsSeen: number[] = []
  bpm?: number
  private preview = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' })
  private pitch = inference()
  private style = inference()
  private pitchReady = false
  private styleReady = false
  private run = -1
  private track!: Track
  private pending: Frame[] = []
  private lastStyle?: AI
  private voicedFrom = 0
  private missingStyle: Frame[][] = []
  private priorStyle?: Frame[]
  private pitchAt = -Infinity
  private styleAt = -Infinity
  private end = 0

  constructor(warn: (message: string) => void) {
    this.preview.onerror = () => warn('실시간 분석 작업을 확인해 주세요.')
    this.preview.onmessage = ({ data }) => {
      if (data.run !== this.run) return
      const { frames, start } = this.track
      const point: Frame = data.frame
      if (point.t < start || point.t <= (frames.at(-1)?.t ?? -1)) return
      frames.push(point)
      if (point.level >= data.gate) {
        point.ai = this.lastStyle
        // Keep only references to unclassified previews during model warm-up.
        if (!point.ai) {
          const last = this.missingStyle.at(-1)
          if (!last || this.voicedFrom === frames.length - 1 || point.t - last[0].t > 0.192) {
            this.missingStyle.push([point])
            if (this.missingStyle.length > 32) this.missingStyle.shift()
          } else last.push(point)
        }
        this.pending.push(point)
        if (this.pending.length > 256) this.pending.shift()
        if (this.styleReady && this.end - this.styleAt >= 0.16) {
          this.styleReady = false
          this.styleAt = this.end
          this.request(this.style, this.end, 0.25)
        } else if (this.styleReady && this.end - this.styleAt < 0.08) this.fillStyle()
      } else {
        this.lastStyle = undefined
        this.styleAt = -Infinity
        this.voicedFrom = frames.length
      }
      this.correct()
    }
    this.pitch.onerror = () => warn('SwiftF0 보정 오류 · 파형과 배음으로 분석을 계속합니다.')
    this.pitch.onmessage = ({ data }) => {
      if (data.error) return warn('SwiftF0 로드 또는 보정 실패 · 파형과 배음으로 분석합니다.')
      this.pitchReady = true
      if (data.run === this.run) {
        for (const point of data.refined) {
          const match = at(this.track.frames, point.t)
          // A newer timbre result may have arrived while pitch was running.
          if (match && match.t === point.t) {
            match.hz = point.hz
            match.harmonic = point.harmonic
            match.confidence = point.confidence
          }
        }
      }
      this.correct()
    }
    this.style.onerror = () => warn('음색 AI 오류 · 피치 분석은 계속됩니다.')
    this.style.onmessage = ({ data }) => {
      if (data.error) return warn('음색 AI를 사용할 수 없어 음향 지표만 표시합니다.')
      this.styleReady = true
      if (data.run !== this.run) return
      if (this.priorStyle) {
        for (const f of this.priorStyle) f.ai ??= data.ai
        this.priorStyle = undefined
        return
      }
      if (data.end !== this.styleAt) return
      this.lastStyle = data.ai
      // The 250 ms window is centred 125 ms before its end. Include
      // previews already displayed since that centre, up to the last rest.
      const { frames } = this.track
      for (let i = frames.length - 1; i >= this.voicedFrom && frames[i].t >= data.end - 0.125; i--)
        frames[i].ai = data.ai
    }
    this.pitch.postMessage({ init: 'pitch' })
    if (
      typeof window !== 'undefined' &&
      '__TAURI_INTERNALS__' in window &&
      /Android/i.test(navigator.userAgent)
    ) {
      const { port1, port2 } = new MessageChannel()
      this.native = port1
      port1.onmessage = async ({ data }) => {
        try {
          const { invoke } = await import('@tauri-apps/api/core')
          const scores = await invoke('android_microphone', { action: 'timbre', features: Array.from(data) })
          port1.postMessage(scores)
        } catch {
          port1.postMessage(null)
        }
      }
      this.style.postMessage({ init: 'style', native: port2 }, [port2])
    } else this.style.postMessage({ init: 'style' })
  }

  start(track: Track, run: number) {
    // Invalidate results from the previous loop before the first new packet.
    this.beatAt = -Infinity
    this.beatsSeen = []
    this.bpm = undefined
    if (!this.beats) {
      const worker = (this.beats = new Worker(new URL('./beat.worker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = ({ data }) => {
        this.beatReady = !data.error
        if (data.run !== this.run || !data.beats) return
        for (const t of data.beats) {
          if (t < this.track.start || t > this.end + 0.06 || t <= (this.beatsSeen.at(-1) ?? -Infinity) + 0.2)
            continue
          this.beatsSeen.push(t)
          if (this.beatsSeen.length > 8) this.beatsSeen.shift()
        }
        const intervals = this.beatsSeen
          .slice(1)
          .map((x, i) => x - this.beatsSeen[i])
          .filter((d) => d >= 0.25 && d <= 1.5)
          .sort((a, b) => a - b)
        this.bpm =
          intervals.length >= 3 && this.end - this.beatsSeen.at(-1)! < 1.8
            ? Math.round(60 / intervals[intervals.length >> 1])
            : undefined
      }
    }
    this.run = run
    this.track = track
    this.voicedFrom = track.frames.length
    this.end = track.start
    this.pending.length = 0
    this.missingStyle.length = 0
    this.priorStyle = undefined
    this.pitchAt = -Infinity
    this.lastStyle = undefined
    this.styleAt = -Infinity
  }

  capture(head: number, t: number, gate: number) {
    this.end = t
    const size = 127 * 882
    if (this.beatReady && head >= size && t - this.beatAt >= 0.16) {
      this.beatReady = false
      this.beatAt = t
      const pcm = this.track.samples.slice(head - size, head)
      this.beats!.postMessage({ pcm, run: this.run, start: this.track.start + (head - size) / SR }, [
        pcm.buffer,
      ])
    }
    const pcm = this.track.samples.slice(Math.max(0, head - Math.ceil(0.065 * SR)), head)
    this.preview.postMessage({ pcm, run: this.run, t, gate }, [pcm.buffer])
  }

  private request(worker: Worker, end: number, duration: number, frames?: Frame[]) {
    const head = Math.ceil((end - this.track.start) * SR)
    const pcm = this.track.samples.slice(Math.max(0, head - Math.ceil(duration * SR)), head)
    worker.postMessage({ pcm, end, frames, run: this.run }, [pcm.buffer])
  }

  // Use the first half of a refresh interval for one older window.
  // Its result must never replace the current live prediction.
  private fillStyle() {
    while (this.missingStyle.length) {
      const group = this.missingStyle[0]
      if (group.every((f) => f.ai)) {
        this.missingStyle.shift()
        continue
      }
      const end = (group[0].t + group[group.length - 1].t) / 2 + 0.125
      if (end > this.end) return
      this.priorStyle = this.missingStyle.shift()
      this.styleReady = false
      this.request(this.style, end, 0.25)
      return
    }
  }

  private correct() {
    if (!this.pitchReady) return
    const frames = takePitchBatch(this.pending, this.end, this.pitchAt)
    if (!frames) return
    const last = frames[frames.length - 1].t
    this.pitchReady = false
    if (last + lookahead >= this.end - 0.1) this.pitchAt = this.end
    this.request(this.pitch, last + lookahead, last - frames[0].t + 2 * lookahead + step, frames)
  }

  terminate() {
    this.run = -1
    this.native?.close()
    this.beats?.terminate()
    this.preview.terminate()
    this.pitch.terminate()
    this.style.terminate()
  }
}
