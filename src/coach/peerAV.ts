import { encoderConfig } from '../audio/videoEncoder.ts'
import { Pictures } from './webm.ts'
// Linux companion for WebKitGTK builds with WebCodecs but without browser
// WebRTC. Only the instructor's explicitly selected stream ever enters encode.
export type Frame = { kind: 'frame'; video: boolean; stamp: number; data: string; key?: boolean }
type Sink = { write: (f: Frame) => Promise<void>; fail: () => void; pending: number }
type Broadcast = {
  sinks: Set<Sink>
  ready: Promise<void>
  force: boolean
  stop: () => void
}

const feeds = new WeakMap<MediaStream, Broadcast>()

function broadcast(stream: MediaStream, preview?: HTMLVideoElement | null): Broadcast {
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
  const sinks = new Set<Sink>()
  const start = Math.round(performance.now() * 1000)
  let closed = false
  let input: AudioWorkletNode | undefined
  let image: VideoEncoder | undefined
  let timer: number | undefined
  const fail = () => {
    if (!closed) for (const sink of [...sinks]) sink.fail()
  }
  function transmit(frame: EncodedAudioChunk | EncodedVideoChunk, moving: boolean) {
    if (closed || !sinks.size) return
    const bytes = new Uint8Array(frame.byteLength)
    frame.copyTo(bytes)
    let data = ''
    for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192))
    const packet: Frame = {
      kind: 'frame',
      video: moving,
      stamp: Math.max(0, Math.round(frame.timestamp)),
      data: btoa(data),
    }
    for (const sink of sinks) {
      // Bound each seat independently. Preserve audio during transient video overload.
      if (moving && sink.pending >= 4) {
        feed.force = true
        continue
      }
      // WebKit may stall IPC for one or two frames while taking a screenshot
      // or moving windows. Drop late samples instead of ejecting the student.
      // Control messages still check the connection and close on transport loss.
      if (sink.pending >= 12) continue
      sink.pending++
      void sink
        .write(packet)
        .catch(sink.fail)
        .finally(() => sink.pending--)
    }
  }
  const audio = new AudioEncoder({ output: (c) => transmit(c, false), error: fail })
  async function setup() {
    await ctx.resume()
    if (closed) return
    audio.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 96000 })
    await ctx.audioWorklet.addModule('/input.js')
    if (closed) return
    input = new AudioWorkletNode(ctx, 'vocal-input', { channelCountMode: 'explicit', channelCount: 1 })
    // 20 ms Opus frames are 960 samples, independent of the Worklet block size.
    let block = new Float32Array(960),
      fill = 0
    input.port.onmessage = ({ data }: { data: { pcm: Float32Array; end: number } }) => {
      if (closed || audio.state !== 'configured') return
      const { pcm, end } = data
      for (let i = 0; i < pcm.length; i++) {
        block[fill++] = pcm[i]
        if (fill !== 960) continue
        if (audio.encodeQueueSize >= 10) {
          fill = 0
          continue
        }
        const stamp = start + Math.round(1e6 * (end - (pcm.length - i - 1 + 960) / 48000))
        const samples = new AudioData({
          format: 'f32',
          data: block,
          sampleRate: 48000,
          numberOfFrames: 960,
          numberOfChannels: 1,
          timestamp: stamp,
        })
        try {
          audio.encode(samples)
        } finally {
          samples.close()
        }
        fill = 0
      }
    }
    ctx.createMediaStreamSource(stream).connect(input).connect(ctx.destination)
    if (!stream.getVideoTracks().length) return
    // WebKit suspends detached muted players. The visible preview is already
    // attached to this exact stream. Never sample another, stale preview.
    const player = preview
    if (!player || player.srcObject !== stream) throw Error('시범 영상을 다시 열어 주세요.')
    const canvas = document.createElement('canvas')
    const width = (canvas.width = 640)
    const ratio = player.videoWidth ? player.videoHeight / player.videoWidth : 9 / 16
    const height = (canvas.height = Math.min(960, Math.max(240, 2 * Math.round((width * ratio) / 2))))
    const draw = canvas.getContext('2d', { alpha: false })!
    const encoder = (image = new VideoEncoder({ output: (c) => transmit(c, true), error: fail }))
    encoder.configure(
      await encoderConfig({
        codec: 'vp8',
        width,
        height,
        latencyMode: 'realtime',
        bitrate: 720000,
        framerate: 20,
      }),
    )
    let since = 0
    timer = window.setInterval(() => {
      if (closed || player.readyState < 2 || encoder.encodeQueueSize >= 2) return
      draw.drawImage(player, 0, 0, width, height)
      const frame = new VideoFrame(canvas, { timestamp: Math.round(performance.now() * 1000) })
      const keyFrame = feed.force || since >= 38
      try {
        encoder.encode(frame, { keyFrame })
        feed.force = false
        since = keyFrame ? 0 : since + 1
      } catch {
        fail()
      } finally {
        frame.close()
      }
    }, 50)
  }
  function stop() {
    if (closed) return
    closed = true
    clearInterval(timer)
    if (input) {
      input.port.onmessage = null
      input.port.close()
      input.disconnect()
    }
    if (audio.state !== 'closed') audio.close()
    if (image && image.state !== 'closed') image.close()
    void ctx.close().catch(() => {})
    feeds.delete(stream)
  }
  const feed = { sinks, ready: setup(), force: true, stop }
  return feed
}

// Share one encode across all seats. Dropping one student must never stop
// preview, recording, or an active broadcast to the remaining students.
export async function shareClass(
  stream: MediaStream,
  write: Sink['write'],
  fail: Sink['fail'],
  preview?: HTMLVideoElement | null,
) {
  const feed = feeds.get(stream) ?? broadcast(stream, preview)
  feeds.set(stream, feed)
  const sink = { write, fail, pending: 0 }
  feed.sinks.add(sink)
  feed.force = true
  const stop = () => {
    feed.sinks.delete(sink)
    if (!feed.sinks.size) feed.stop()
  }
  try {
    await feed.ready
  } catch (e) {
    stop()
    throw e
  }
  return {
    stop,
    refresh() {
      feed.force = true
    },
  }
}

export const presentations = new WeakMap<
  MediaStream,
  { film: Pictures; voice: (on: boolean) => Promise<void> }
>()
export function listenToClass(media: (stream: MediaStream) => void, fail: () => void) {
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
  const target = ctx.createGain()
  target.gain.value = 0
  target.connect(ctx.destination)
  // The token identifies this seat. Audio goes through an explicit gain
  // instead of an invisible, auto-suspended media player.
  const stream = new MediaStream()
  const film = new Pictures(fail)
  let audible = false
  async function voice(on: boolean) {
    audible = on
    if (!on) {
      target.gain.value = 0
      return
    }
    if (ctx.state !== 'running') await ctx.resume()
    if (!closed && audible) target.gain.value = 1
  }
  presentations.set(stream, { film, voice })
  let closed = false,
    next = 0,
    stamp = 0,
    origin = 0
  const audio = new AudioDecoder({
    output: (samples) => {
      try {
        if (closed || !audible || ctx.state !== 'running') return
        const b = ctx.createBuffer(1, samples.numberOfFrames, samples.sampleRate)
        samples.copyTo(b.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
        const src = ctx.createBufferSource()
        src.buffer = b
        src.connect(target)
        // Use the sender's RTP clock across packet jitter. A pause/discontinuity
        // re-primes the playout buffer instead of accumulating seconds of delay.
        const now = ctx.currentTime
        let when = origin + (samples.timestamp - stamp) / 1e6
        if (!stamp || when < now - 0.012 || when > now + 0.24) {
          origin = when = now + 0.07
          stamp = samples.timestamp
        }
        if (Math.abs(next - when) < 0.002) when = next
        src.start(Math.max(now, when))
        next = when + b.duration
      } finally {
        samples.close()
      }
    },
    error: () => {
      if (!closed) fail()
    },
  })
  audio.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 })
  media(stream)
  return {
    add(frame: Frame) {
      if (closed) return
      const data = Uint8Array.from(atob(frame.data), (c) => c.charCodeAt(0))
      if (!frame.video) {
        if (audible && ctx.state === 'running' && audio.state === 'configured' && audio.decodeQueueSize < 12)
          audio.decode(new EncodedAudioChunk({ type: 'key', timestamp: frame.stamp, data }))
        return
      }
      film.add(data, frame.stamp)
    },
    stop() {
      if (closed) return
      closed = true
      if (audio.state !== 'closed') audio.close()
      film.detach()
      target.disconnect()
      presentations.delete(stream)
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close().catch(() => {})
    },
  }
}
