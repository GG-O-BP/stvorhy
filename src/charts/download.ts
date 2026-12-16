import { ui, term, format, locale } from '../i18n/index.ts'
import { songTitle } from '../i18n/display.ts'
import { layoutNames, type Layout } from './layout.ts'
import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  Input,
  Mp4OutputFormat,
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
} from 'mediabunny'
import { SR } from '../audio/core.ts'
import { exportFilename, saveFile } from '../audio/io.ts'
import { takeMix, wave } from '../audio/mix.ts'
import type { Studio } from '../studio.ts'
import { fps, height, width, moviePainter, movieSettings, type Packet, type Sources } from './movie.ts'
import { moviePackets } from './recording.ts'

type Progress = (fraction: number) => void
type FileData = { data: Uint8Array; ext: string; mime: string }
const titles = { audio: '오디오', ...layoutNames }
export type Choice = keyof typeof titles

async function mux(
  layout: Layout,
  frames: Packet[],
  pcm: Float32Array,
  signal: AbortSignal,
  progress: Progress,
): Promise<FileData> {
  const target = new BufferTarget()
  const output = new Output({ target, format: new WebMOutputFormat() })
  const video = new EncodedVideoPacketSource('vp8')
  const audio = new AudioSampleSource({ codec: 'opus', bitrate: 128000 })
  output.addVideoTrack(video)
  output.addAudioTrack(audio)
  const decoderConfig = { codec: 'vp8', codedWidth: width, codedHeight: height(layout) }
  try {
    await output.start()
    // Interleave small blocks to bound muxer backpressure for long recordings.
    let index = 0
    for (let pos = 0; pos < pcm.length; pos += SR / 2) {
      signal.throwIfAborted()
      const end = Math.min(pos + SR / 2, pcm.length)
      const sample = new AudioSample({
        data: pcm.subarray(pos, end),
        format: 'f32-planar',
        numberOfChannels: 1,
        sampleRate: SR,
        timestamp: pos / SR,
      })
      try {
        await audio.add(sample)
      } finally {
        sample.close()
      }
      while (index < frames.length && frames[index].timestamp < (1e6 * end) / SR) {
        const { data, type, timestamp, duration } = frames[index]
        await video.add(
          new EncodedPacket(data, type, timestamp / 1e6, duration / 1e6),
          index === 0 ? { decoderConfig } : undefined,
        )
        index++
      }
      progress(end / pcm.length)
    }
    video.close()
    audio.close()
    await output.finalize()
    return { data: new Uint8Array(target.buffer!), ext: 'webm', mime: 'video/webm' }
  } catch (error) {
    await output.cancel()
    throw error
  }
}

// MediaRecorder often emits a live WebM with no seek index or duration.
// Copy the original compressed tracks into a finalized, seekable container.
async function finalizeStream(blob: Blob, mime: string, duration: number, signal: AbortSignal) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const target = new BufferTarget()
    const output = new Output({
      target,
      format: mime === 'video/webm' ? new WebMOutputFormat() : new Mp4OutputFormat(),
    })
    const copy = await Conversion.init({
      input,
      output,
      copy: { mode: 'forced', shiftTolerance: Infinity },
      trim: { end: duration },
    })
    if (!copy.isValid || copy.utilizedTracks.length !== 2)
      throw Error('영상과 소리를 모두 저장할 수 없습니다.')
    await copy.execute({ pauseSignal: signal })
    if (signal.aborted) {
      await copy.cancel()
      signal.throwIfAborted()
    }
    return new Uint8Array(target.buffer!)
  } finally {
    input.dispose()
  }
}

// Older WebViews may expose MediaRecorder without WebCodecs. Send the same
// samples only to a stream destination, never to the device's speakers.
async function streamMovie(
  sources: Sources,
  settings: ReturnType<typeof movieSettings>,
  layout: Layout,
  pcm: Float32Array,
  signal: AbortSignal,
  progress: Progress,
): Promise<FileData> {
  const canvas = document.createElement('canvas')
  const mimeType =
    typeof MediaRecorder !== 'undefined' &&
    ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
  if (!mimeType || !canvas.captureStream)
    throw Error('이 기기에서 영상 인코더를 열 수 없습니다. 오디오는 WAV로 저장할 수 있어요.')
  const paint = moviePainter(layout, canvas)
  const stream = canvas.captureStream(fps)
  const context = new AudioContext()
  let tick = 0
  let recorder: MediaRecorder | undefined
  let cancel: (() => void) | undefined
  try {
    await context.resume()
    signal.throwIfAborted()
    const source = context.createBufferSource()
    // Give the recorder time to drain its final audio packet before trimming.
    source.buffer = context.createBuffer(1, pcm.length + Math.round(0.08 * SR), SR)
    source.buffer.getChannelData(0).set(pcm)
    const destination = context.createMediaStreamDestination()
    destination.channelCount = 1
    source.connect(destination)
    stream.addTrack(destination.stream.getAudioTracks()[0])
    const writer = (recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3200000 }))
    const parts: Blob[] = []
    await new Promise<void>((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      writer.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      writer.onerror = () => reject(Error('영상을 저장하지 못했습니다.'))
      writer.onstop = () => resolve()
      source.onended = () => {
        if (writer.state === 'recording') writer.stop()
      }
      writer.start(1000)
      const start = context.currentTime
      source.start(start)
      const draw = () => {
        if (writer.state !== 'recording') return
        try {
          const elapsed = Math.min(pcm.length / SR, context.currentTime - start)
          paint(sources, settings, elapsed)
          progress(Math.min(1, (elapsed * SR) / pcm.length))
          tick = window.setTimeout(draw, 1000 / fps)
        } catch (e) {
          reject(e)
        }
      }
      draw()
    })
    if (!parts.length) throw Error('저장할 영상이 없습니다.')
    const mime = mimeType.split(';')[0]
    const data = await finalizeStream(new Blob(parts), mime, pcm.length / SR, signal)
    return { data, ext: mime.split('/')[1], mime }
  } finally {
    clearTimeout(tick)
    if (cancel) signal.removeEventListener('abort', cancel)
    if (recorder?.state === 'recording') recorder.stop()
    stream.getTracks().forEach((t) => t.stop())
    await context.close()
  }
}

async function videoFile(
  sources: Sources,
  settings: ReturnType<typeof movieSettings>,
  layout: Layout,
  pcm: Float32Array,
  signal: AbortSignal,
  progress: Progress,
) {
  if (
    typeof VideoEncoder !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    (await canEncodeAudio('opus', { sampleRate: SR, numberOfChannels: 1, bitrate: 128000 }))
  ) {
    try {
      const frames = await moviePackets(sources, settings, layout, signal, (v) => progress(v * 0.85))
      signal.throwIfAborted()
      return await mux(layout, frames, pcm, signal, (v) => progress(0.85 + v * 0.15))
    } catch (error) {
      signal.throwIfAborted()
      console.info('기기 영상 녹화기로 재시도합니다.', error)
    }
  }
  return streamMovie(sources, settings, layout, pcm, signal, progress)
}

export async function downloadTake(s: Studio, choices: Choice[], signal: AbortSignal) {
  signal.throwIfAborted()
  const { student, guide, lyrics } = s.song
  if (!student?.samples.length || !choices.length) throw Error('저장할 녹음과 형식을 선택하세요.')
  const pcm = takeMix(s.song, s.mix, s.offset)
  const settings = movieSettings(s)
  const language = locale
  const base = (songTitle(s.song) || ui('녹음')) + (s.demo ? ui('-합성예시') : '')
  const files: Record<string, Uint8Array> = {}
  for (const [index, id] of choices.entries()) {
    signal.throwIfAborted()
    const progress = (v: number) =>
      s.progress({
        stage: id === 'audio' ? ui('오디오 내보내기') : format('{} 영상 내보내기', term(titles[id])),
        progress: (index + v) / choices.length,
      })
    progress(0)
    const file =
      id === 'audio'
        ? { data: wave(pcm), ext: 'wav', mime: 'audio/wav' }
        : await videoFile({ student, guide, lyrics }, settings, id, pcm, signal, progress)
    signal.throwIfAborted()
    const filename = base + '-' + term(titles[id], language) + '.' + file.ext
    if (choices.length === 1) {
      await s.prepareDownload(signal)
      return saveFile(filename, file.data, file.mime)
    }
    files[exportFilename(filename)] = file.data
  }
  s.progress({ stage: 'ZIP 파일로 묶는 중', progress: 1 })
  const { zipSync } = await import('fflate')
  signal.throwIfAborted()
  const archive = zipSync(files, { level: 0 })
  await s.prepareDownload(signal)
  await saveFile(base + '.zip', archive, 'application/zip')
}
