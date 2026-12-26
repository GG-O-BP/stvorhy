import { encoderConfig } from '../audio/videoEncoder.ts'
import { movieSize, type MovieAspect, type Layout } from './layout.ts'
import { fps, moviePainter, restoreMovieTrack, type Block, type Packet } from './movie.ts'

async function stream(layout: Layout, aspect: MovieAspect) {
  const { width, height } = movieSize(layout, aspect)
  const paint = moviePainter(layout, aspect)
  const packets: Packet[] = []
  let failure: Error | undefined
  let resume: (() => void) | undefined
  const encoder = new VideoEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      packets.push({ data, type: chunk.type, timestamp: chunk.timestamp, duration: chunk.duration! })
    },
    error(error) {
      failure = error
      resume?.()
    },
  })
  const queueLimit = 4
  const hasDequeue = Reflect.has(encoder, 'ondequeue')
  if (hasDequeue) {
    encoder.ondequeue = () => {
      if (encoder.encodeQueueSize < queueLimit) resume?.()
    }
  }
  encoder.configure(
    await encoderConfig({
      codec: 'vp8',
      width,
      height,
      framerate: fps,
      bitrate: Math.max(1800000, Math.round(width * height * 3.1)),
      latencyMode: 'quality',
    }),
  )
  return async ({ first, end, duration, sources, settings, recording }: Block) => {
    for (let i = first; i < end; i++) {
      // Pace both streams while the microphone and pitch models are active.
      // Once stopped, catch up without delaying the transport.
      if (recording && i > first) await new Promise((resolve) => setTimeout(resolve, 500 / fps))
      const timestamp = Math.round((i * 1e6) / fps)
      const frame = new VideoFrame(paint(sources, settings, i / fps), {
        timestamp,
        duration: Math.round(Math.min((i + 1) / fps, duration) * 1e6) - timestamp,
      })
      try {
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      } finally {
        frame.close()
      }
      // Keep at most four frames queued. Wait for one free slot instead of
      // draining the codec in the middle of a block.
      if (i + 1 < end && encoder.encodeQueueSize >= queueLimit) {
        if (hasDequeue) {
          await new Promise<void>((resolve) => (resume = resolve))
          resume = undefined
        } else await encoder.flush()
        if (failure) throw failure
      }
    }
    await encoder.flush()
    if (failure) throw failure
    if (packets.length !== end - first) throw Error('누락된 영상 프레임')
    if (!recording && end >= duration * fps - 1e-6) encoder.close()
    const frames = packets.splice(0)
    self.postMessage({ layout, frames }, { transfer: frames.map((p) => p.data.buffer) })
  }
}

// The main thread sends another block only after both encoders have drained.
const streams = new Map<Layout, ReturnType<typeof stream>>()
const restoreStudent = restoreMovieTrack()
const restoreGuide = restoreMovieTrack()
self.onmessage = async ({ data }: MessageEvent<Block>) => {
  try {
    restoreStudent(data.sources.student)
    if (data.sources.guide) restoreGuide(data.sources.guide)
    await Promise.all(
      data.layouts.map(async (layout) => {
        if (!streams.has(layout)) streams.set(layout, stream(layout, data.settings.aspect))
        return (await streams.get(layout)!)(data)
      }),
    )
    self.postMessage({ ready: true })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
