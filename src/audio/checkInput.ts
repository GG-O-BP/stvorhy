import { SR } from './core.ts'
import { androidApp, AndroidInput } from './android.ts'
import { dryChannel } from '../coach/criteria.ts'
import type { Studio } from '../studio.ts'

// An explicit short sample, separate from the transport. No program return,
// library write, recovery journal or live PCM after the caller leaves the tool.
export async function sampleInput(
  s: Studio,
  seconds: number,
  signal: AbortSignal,
  progress: (part: number) => void,
) {
  if (s.liveOn || s.waiting || s.stage || seconds < 0.5 || seconds > 8)
    throw Error('마이크 입력을 확인하세요.')
  if (s.mode) s.stop()
  s.coach.stopTone?.()
  const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
  await ctx.resume()
  signal.throwIfAborted()
  const dry = dryChannel(s.coach.book.inputSetup)
  let pcm: Float32Array | undefined,
    rateIn = 0
  let stream: MediaStream | undefined,
    input: AndroidInput | undefined,
    mic: MediaStreamAudioSourceNode | undefined
  let node: AudioWorkletNode | ScriptProcessorNode | undefined
  let k = 0
  let accept!: (x: Float32Array) => void, fail!: (e: unknown) => void
  const ready = new Promise<Float32Array>((a, b) => {
    accept = a
    fail = b
  })
  void ready.catch(() => {})
  const cleanup = () => {
    input?.close()
    input = undefined
    mic?.disconnect()
    if (node && 'port' in node) {
      node.port.onmessage = null
      node.port.close()
    } else if (node) node.onaudioprocess = null
    node?.disconnect()
    stream?.getTracks().forEach((t) => t.stop())
  }
  const stop = () => {
    cleanup()
    fail(signal.reason ?? Error('입력이 중단됐습니다.'))
  }
  const capture = (samples: Float32Array, _end: number, rate: number) => {
    if (signal.aborted || k === pcm?.length) return
    if (!pcm) {
      rateIn = rate
      pcm = new Float32Array(Math.round(seconds * rate))
    }
    if (rate !== rateIn) return stop()
    const n = Math.min(samples.length, pcm.length - k)
    pcm.set(samples.subarray(0, n), k)
    k += n
    progress(k / pcm.length)
    if (k === pcm.length) accept(pcm)
  }
  let timeout = 0
  signal.addEventListener('abort', stop, { once: true })
  window.addEventListener('studio-audiochange', stop)
  try {
    if (androidApp) {
      input = new AndroidInput()
      await input.open(ctx, s.prefs.device, capture, stop)
    } else {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: s.prefs.device ? { exact: s.prefs.device } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: dry == null ? { ideal: 1 } : { exact: 2 },
        },
      })
      signal.throwIfAborted()
      const track = stream.getAudioTracks()[0]
      track.onended = stop
      mic = ctx.createMediaStreamSource(stream)
      try {
        if (!s.workletLoaded) {
          await ctx.audioWorklet.addModule('/input.js')
          s.workletLoaded = true
        }
        const tap = new AudioWorkletNode(ctx, 'vocal-input', { processorOptions: { dry } })
        tap.port.onmessage = ({ data }) => {
          if (data.missing) stop()
          else capture(data.pcm, data.end, ctx.sampleRate)
        }
        node = tap
      } catch {
        if (dry != null && track.getSettings().channelCount !== 2) throw Error('L / R')
        const tap = ctx.createScriptProcessor(1024, dry == null ? 1 : 2, 1)
        tap.onaudioprocess = (e) => capture(e.inputBuffer.getChannelData(dry ?? 0), 0, ctx.sampleRate)
        node = tap
      }
      signal.throwIfAborted()
      mic.connect(node)
      node.connect(ctx.destination)
    }
    timeout = window.setTimeout(stop, (seconds + 4) * 1000)
    const raw = await ready
    signal.throwIfAborted()
    clearTimeout(timeout)
    cleanup()
    if (rateIn === SR) return raw
    // Resample once with the same band-limited conversion as imported media.
    // Nearest-neighbour conversion of a 1 kHz note from a 48 kHz microphone
    // creates spurious bands in the room comparison.
    const offline = new OfflineAudioContext(1, Math.round(seconds * SR), SR)
    const source = offline.createBufferSource()
    source.buffer = offline.createBuffer(1, raw.length, rateIn)
    source.buffer.getChannelData(0).set(raw)
    source.connect(offline.destination)
    source.start()
    const converted = await offline.startRendering()
    signal.throwIfAborted()
    return converted.getChannelData(0)
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', stop)
    window.removeEventListener('studio-audiochange', stop)
    cleanup()
  }
}
