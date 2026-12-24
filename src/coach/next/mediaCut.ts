import {
  ALL_FORMATS,
  HLS_FORMATS,
  Input,
  BlobSource,
  CanvasSink,
  AudioSampleSink,
  Output,
  WebMOutputFormat,
  BufferTarget,
  StreamTarget,
  type StreamTargetChunk,
  CanvasSource,
  AudioBufferSource,
  canEncodeVideo,
  canEncodeAudio,
  type InputAudioTrack,
} from 'mediabunny'
import { SR, type Segment } from '../../audio/core.ts'
import { wave, writeWave } from '../../audio/mix.ts'
import { MediaChunks } from './mediaChunks.ts'
const open = (file: Blob) =>
  new Input({ source: new BlobSource(file), formats: ALL_FORMATS.filter((x) => !HLS_FORMATS.includes(x)) })
async function describe(input: Input) {
  const video = await input.getPrimaryVideoTrack(),
    audio = await input.getAudioTracks()
  const start = await input.getFirstTimestamp(),
    duration = (await input.computeDuration()) - start
  if (!(duration > 0 && Number.isFinite(duration) && duration < 86400) || (!video && !audio.length))
    throw RangeError()
  return {
    start,
    duration,
    format: (await input.getFormat()).name,
    mime: (await input.getFormat()).mimeType,
    video: video
      ? {
          width: await video.getDisplayWidth(),
          height: await video.getDisplayHeight(),
          codec: await video.getCodec(),
          ok: await video.canDecode(),
        }
      : undefined,
    audio: await Promise.all(
      audio.map(async (t) => ({
        codec: await t.getCodec(),
        channels: await t.getNumberOfChannels(),
        ok: await t.canDecode(),
      })),
    ),
  }
}
export type FileInfo = Awaited<ReturnType<typeof describe>>
export async function fileInfo(file: Blob) {
  const input = open(file)
  try {
    return await describe(input)
  } finally {
    input.dispose()
  }
}
export async function bookends(file: Blob, signal: AbortSignal) {
  const input = open(file)
  const cancel = () => input.dispose()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    const info = await describe(input),
      track = await input.getPrimaryVideoTrack()
    const images: string[] = []
    signal.throwIfAborted()
    if (info.video?.ok && track) {
      const sink = new CanvasSink(track, { width: Math.min(400, info.video.width), poolSize: 1 })
      const first = await track.getFirstTimestamp(),
        last = await track.computeDuration()
      for await (const frame of sink.canvasesAtTimestamps([first, Math.max(first, last - 0.0001)])) {
        signal.throwIfAborted()
        if (!frame) continue
        const c = frame.canvas instanceof HTMLCanvasElement ? frame.canvas : document.createElement('canvas')
        if (c !== frame.canvas) {
          c.width = frame.canvas.width
          c.height = frame.canvas.height
          c.getContext('2d')!.drawImage(frame.canvas, 0, 0)
        }
        images.push(c.toDataURL('image/jpeg', 0.86))
      }
    }
    return { info, images }
  } finally {
    signal.removeEventListener('abort', cancel)
    input.dispose()
  }
}
// Bound in absolute track time, even for priming samples or a delayed second audio stream.
async function audioRange(track: InputAudioTrack, from: number, to: number, signal: AbortSignal) {
  const rate = await track.getSampleRate()
  const first = Math.ceil(from * rate - 1e-6),
    last = Math.floor(to * rate + 1e-6)
  if (!(last > first && last - first <= 900 * rate)) throw RangeError()
  // Accumulate directly in the resampler's source plane. At 48 kHz this
  // avoids a second 165 MiB float buffer for a 15-minute clip.
  const original =
    rate === SR ? undefined : new AudioBuffer({ length: last - first, sampleRate: rate, numberOfChannels: 1 })
  const samples = original?.getChannelData(0) ?? new Float32Array(last - first)
  let written = 0
  let scratch = new Float32Array(0)
  for await (const frame of new AudioSampleSink(track).samples(from - 0.25, to)) {
    try {
      signal.throwIfAborted()
      if (frame.sampleRate !== rate) throw RangeError()
      const pos = Math.round(frame.timestamp * rate) - first
      const a = Math.max(0, -pos),
        b = Math.min(frame.numberOfFrames, samples.length - pos)
      if (b <= a) continue
      // Copy only the selected frames. Never allocate a full decoded track or
      // feed excluded speech to the resampler, even for interleaved input.
      if (scratch.length < b - a) scratch = new Float32Array(b - a)
      const src = scratch.subarray(0, b - a)
      for (let c = 0; c < frame.numberOfChannels; c++) {
        frame.copyTo(src, { format: 'f32-planar', planeIndex: c, frameOffset: a, frameCount: b - a })
        for (let i = 0; i < src.length; i++) samples[pos + a + i] += src[i] / frame.numberOfChannels
      }
      written += b - a
    } finally {
      frame.close()
    }
  }
  if (!written) throw RangeError()
  if (!original) return samples
  // Resample the already cropped buffer. A filter never observes excluded speech.
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.round((samples.length * SR) / rate)), SR)
  const node = ctx.createBufferSource()
  node.buffer = original
  node.connect(ctx.destination)
  node.start()
  return (await ctx.startRendering()).getChannelData(0)
}
export type ClipOptions = { range: Segment; video: boolean; audio: number }
export function canTrim(info: FileInfo, { range: [a, b], video, audio }: ClipOptions) {
  return (
    a >= 0 &&
    b <= info.duration + 1e-5 &&
    b - a >= 0.05 - 1e-9 &&
    b - a <= 900 &&
    (!video || !!info.video?.ok) &&
    (audio === -1 ? video : Number.isInteger(audio) && !!info.audio[audio]?.ok)
  )
}
export async function trimMedia(
  file: Blob,
  options: ClipOptions,
  signal: AbortSignal,
  progress: (v: number) => void,
) {
  const input = open(file)
  const [a, b] = options.range
  const cancel = () => input.dispose()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    const info = await describe(input)
    if (!canTrim(info, options)) throw RangeError()
    const src = info.start + a,
      end = info.start + b
    const track = (await input.getAudioTracks())[options.audio]
    if (options.audio !== -1 && !track) throw Error('audio')
    signal.throwIfAborted()
    const pcm = track ? await audioRange(track, src, end, signal) : undefined
    signal.throwIfAborted()
    if (!options.video) {
      if (!pcm) throw Error('audio')
      const limit = 1024 * 1024
      if (pcm.length * 2 + 44 <= limit)
        return new File([wave(pcm)], 'Stvorhy-clip.wav', { type: 'audio/wav' })
      const parts: Blob[] = []
      await writeWave(pcm, limit, async (bytes) => {
        signal.throwIfAborted()
        parts.push(new Blob([bytes]))
      })
      return new File(parts, 'Stvorhy-clip.wav', { type: 'audio/wav' })
    }
    const video = await input.getPrimaryVideoTrack()
    if (
      !video ||
      !info.video?.ok ||
      !(await canEncodeVideo('vp8')) ||
      (pcm && !(await canEncodeAudio('opus')))
    )
      throw Error('codec')
    const scale = Math.min(1, 1920 / Math.max(info.video.width, info.video.height))
    const canvas = document.createElement('canvas')
    canvas.width = 2 * Math.max(1, Math.floor((info.video.width * scale) / 2))
    canvas.height = 2 * Math.max(1, Math.floor((info.video.height * scale) / 2))
    const ctx = canvas.getContext('2d')!
    const sink = new CanvasSink(video, {
      width: canvas.width,
      height: canvas.height,
      fit: 'contain',
      poolSize: 1,
    })
    // Let the muxer patch its seek table without growing a contiguous
    // ArrayBuffer to the size of the movie. Keep the older WebView fallback.
    const chunks = new MediaChunks()
    const target =
      typeof WritableStream === 'undefined'
        ? new BufferTarget()
        : new StreamTarget(
            new WritableStream<StreamTargetChunk>({
              write({ data, position }) {
                signal.throwIfAborted()
                chunks.write(position, data)
              },
            }),
            { chunked: true, chunkSize: chunks.block },
          )
    const output = new Output({ target, format: new WebMOutputFormat() })
    const picture = new CanvasSource(canvas, { codec: 'vp8', bitrate: 1650000 })
    const sound = pcm ? new AudioBufferSource({ codec: 'opus', bitrate: 128000 }) : undefined
    output.addVideoTrack(picture)
    if (sound) output.addAudioTrack(sound)
    try {
      await output.start()
      let written = 0,
        n = 0,
        last = -1
      const fill = async (until: number) => {
        if (!pcm || !sound) return
        const to = Math.min(pcm.length, Math.round(until * SR))
        if (written >= to) return
        const buffer = new AudioBuffer({ length: to - written, sampleRate: SR, numberOfChannels: 1 })
        buffer.getChannelData(0).set(pcm.subarray(written, to))
        await sound.add(buffer)
        written = to
      }
      for await (const frame of sink.canvases(src, end)) {
        signal.throwIfAborted()
        if (frame.timestamp < src || frame.timestamp >= end) continue
        const t = frame.timestamp - src,
          d = Math.min(frame.duration, end - frame.timestamp)
        if (!(d > 0 && t > last)) continue
        if (!n && t > 0.001) {
          ctx.fillStyle = 'black'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          await picture.add(0, t)
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(frame.canvas, 0, 0)
        await picture.add(t, d)
        await fill(t + d)
        last = t
        n++
        progress((t + d) / (b - a))
      }
      if (!n) throw Error('video')
      picture.close()
      await fill(b - a)
      sound?.close()
      signal.throwIfAborted()
      await output.finalize()
      signal.throwIfAborted()
      if (target instanceof BufferTarget && !target.buffer?.byteLength) throw Error('WebM')
      const data = target instanceof BufferTarget ? [target.buffer!] : chunks.parts
      const result = new File(data, 'Stvorhy-clip.webm', { type: 'video/webm' })
      if (!result.size) throw Error('WebM')
      const verified = await fileInfo(result)
      if (
        !verified.video?.ok ||
        verified.audio.length !== Number(!!sound) ||
        verified.duration > b - a + 0.08
      )
        throw Error('WebM')
      return result
    } catch (e) {
      await output.cancel().catch(() => {})
      throw e
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    input.dispose()
  }
}
