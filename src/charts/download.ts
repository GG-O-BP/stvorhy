import { ui, term, locale, prepareTranslations } from '../i18n/index.ts'
import { songTitle } from '../i18n/display.ts'
import { movieOptions, movieSize, type MovieChoice, type MovieAspect, type Layout } from './layout.ts'
import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  Input,
  Mp4OutputFormat,
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  StreamTarget,
  type StreamTargetChunk,
  EncodedPacket,
  EncodedPacketSink,
  EncodedAudioPacketSource,
  EncodedVideoPacketSource,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
} from 'mediabunny'
import { androidApp } from '../audio/android.ts'
import { chunkSize, ExportError, ExportWriter, withExport } from '../audio/androidExport.ts'
import { serviceJob, taskPorts } from '../audio/taskWorker.ts'
import type { Status } from '../audio/io.ts'
import { SR } from '../audio/core.ts'
import { acousticRows, analysisPart, type Acoustics } from '../audio/acoustics.ts'
import { exportFilename, saveFile } from '../audio/io.ts'
import { takeMix, wave, writeWave } from '../audio/mix.ts'
import type { Studio } from '../studio.ts'
import { fps, moviePainter, movieSettings, type Packet, type Sources } from './movie.ts'
import { opusSamples } from './opus.ts'
import { keyFrame } from './webp.ts'
import { moviePackets } from './recording.ts'
import { movieSpectrum, tableRate, type MovieTable } from './movieTable.ts'

type Progress = (fraction: number) => void
type FileData = { data?: Uint8Array; ext: string; mime: string }
export type Choice = 'audio' | MovieChoice

function targetFor(writer?: ExportWriter) {
  if (!writer) return new BufferTarget()
  return new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write: ({ data, position }) => writer.write(data, position),
    }),
    { chunked: true, chunkSize },
  )
}

async function mux(
  sources: Sources,
  settings: ReturnType<typeof movieSettings>,
  layout: Layout,
  pcm: Float32Array,
  signal: AbortSignal,
  progress: Progress,
  writer?: ExportWriter,
): Promise<FileData> {
  const target = targetFor(writer)
  const output = new Output({ target, format: new WebMOutputFormat() })
  const video = new EncodedVideoPacketSource('vp8')
  const audio = new AudioSampleSource({ codec: 'opus', bitrate: 128000 })
  output.addVideoTrack(video)
  output.addAudioTrack(audio)
  const { width, height } = movieSize(layout, settings.aspect)
  const decoderConfig = { codec: 'vp8', codedWidth: width, codedHeight: height }
  try {
    await output.start()
    let index = 0,
      pos = 0
    const consume = async (frames: Packet[]) => {
      signal.throwIfAborted()
      const end = Math.min(Math.round(((index + frames.length) * SR) / fps), pcm.length)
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
      pos = end
      for (const { data, type, timestamp, duration } of frames) {
        signal.throwIfAborted()
        if (timestamp !== Math.round((index * 1e6) / fps)) throw Error('누락된 영상 프레임')
        await video.add(
          new EncodedPacket(data, type, timestamp / 1e6, duration / 1e6),
          index === 0 ? { decoderConfig } : undefined,
        )
        index++
      }
    }
    await moviePackets(sources, settings, layout, signal, progress, consume)
    signal.throwIfAborted()
    if (pos !== pcm.length || index !== Math.ceil((pcm.length * fps) / SR)) throw Error('누락된 영상 프레임')
    video.close()
    audio.close()
    await output.finalize()
    return {
      data: target instanceof BufferTarget ? new Uint8Array(target.buffer!) : undefined,
      ext: 'webm',
      mime: 'video/webm',
    }
  } catch (error) {
    await output.cancel()
    throw error
  }
}

class ShortVideo extends Error {
  readonly recording?: Blob
  constructor(recording?: Blob) {
    super('영상 끝부분을 처리하지 못했습니다. 기본 크기로 다시 시도하세요.')
    this.recording = recording
  }
}

// An overloaded recorder can drop the end of a video twice even after
// halving the frame rate. Redraw from the original tracks on a fixed clock,
// using the intact Opus packets. Encode at most one full canvas at a time.
async function redrawMovie(
  blob: Blob,
  sources: Sources,
  settings: ReturnType<typeof movieSettings>,
  layout: Layout,
  seconds: number,
  signal: AbortSignal,
  progress: Progress,
  writer?: ExportWriter,
): Promise<FileData> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || (await track.getCodec()) !== 'opus') throw new ShortVideo()
    const config = await track.getDecoderConfig()
    if (!config) throw new ShortVideo()
    const target = targetFor(writer)
    const output = new Output({ target, format: new WebMOutputFormat() })
    const video = new EncodedVideoPacketSource('vp8')
    const audio = new EncodedAudioPacketSource('opus')
    output.addVideoTrack(video)
    output.addAudioTrack(audio)
    const canvas = document.createElement('canvas')
    const paint = moviePainter(layout, settings.aspect, canvas)
    const decoderConfig = { codec: 'vp8', codedWidth: canvas.width, codedHeight: canvas.height }
    const packets = new EncodedPacketSink(track).packets()
    const rate = fps / 3
    try {
      await output.start()
      let next = await packets.next()
      if (next.done) throw new ShortVideo()
      let audioSamples = 0,
        first = true
      for (let i = 0; i < Math.ceil(seconds * rate - 1e-8); i++) {
        signal.throwIfAborted()
        const t = i / rate,
          end = Math.min(seconds, (i + 1) / rate)
        paint(sources, settings, t)
        const data = await keyFrame(canvas)
        signal.throwIfAborted()
        if (!data) throw new ShortVideo()
        await video.add(new EncodedPacket(data, 'key', t, end - t), i === 0 ? { decoderConfig } : undefined)
        while (!next.done && audioSamples < Math.round(end * 48000)) {
          signal.throwIfAborted()
          const p = next.value,
            count = opusSamples(p.data)
          if (!count) throw new ShortVideo()
          const packet = p.clone({ timestamp: audioSamples / 48000, duration: count / 48000 })
          await audio.add(packet, first ? { decoderConfig: config } : undefined)
          audioSamples += count
          first = false
          next = await packets.next()
        }
        progress(end / seconds)
      }
      if (audioSamples / 48000 < seconds - 0.06) throw new ShortVideo()
      video.close()
      audio.close()
      await output.finalize()
      return {
        data: target instanceof BufferTarget ? new Uint8Array(target.buffer!) : undefined,
        ext: 'webm',
        mime: 'video/webm',
      }
    } catch (error) {
      await output.cancel()
      throw error
    } finally {
      await packets.return?.(undefined)
    }
  } finally {
    input.dispose()
  }
}

// MediaRecorder often emits a live WebM with no seek index or duration.
// Copy the original compressed tracks into a finalized, seekable container.
async function finalizeStream(
  blob: Blob,
  mime: string,
  duration: number,
  signal: AbortSignal,
  writer?: ExportWriter,
) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    // Audio can keep running when a busy real-time encoder drops the tail.
    // Check the actual video packets before writing anything to the output.
    const video = await input.getPrimaryVideoTrack()
    const last = video && (await new EncodedPacketSink(video).getPacket(Infinity, { metadataOnly: true }))
    if (!last || last.timestamp < duration - 0.35)
      throw new ShortVideo(mime === 'video/webm' ? blob : undefined)
    signal.throwIfAborted()
    const target = targetFor(writer)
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
    return target instanceof BufferTarget ? new Uint8Array(target.buffer!) : undefined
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
  rate: number,
  sink?: ExportWriter,
): Promise<FileData> {
  const canvas = document.createElement('canvas')
  const mimeType =
    typeof MediaRecorder !== 'undefined' &&
    ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
  if (!mimeType || !canvas.captureStream)
    throw Error('이 기기에서 영상 인코더를 열 수 없습니다. 오디오는 WAV로 저장할 수 있어요.')
  const paint = moviePainter(layout, settings.aspect, canvas)
  // Populate the first spectrum and font caches before starting the audio clock.
  paint(sources, settings, 0)
  const stream = canvas.captureStream(rate)
  const context = new AudioContext()
  let tick = 0
  let recorder: MediaRecorder | undefined
  let cancel: (() => void) | undefined
  try {
    await context.resume()
    signal.throwIfAborted()
    const source = context.createBufferSource()
    // Leave headroom to drain pending video and audio. finalizeStream trims
    // the trailing silence back to the sample length of the original take.
    source.buffer = context.createBuffer(1, pcm.length + Math.round(0.55 * SR), SR)
    source.buffer.getChannelData(0).set(pcm)
    const destination = context.createMediaStreamDestination()
    destination.channelCount = 1
    source.connect(destination)
    stream.addTrack(destination.stream.getAudioTracks()[0])
    const writer = (recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: Math.max(3200000, Math.round(canvas.width * canvas.height * 3.1)),
    }))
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
          if (elapsed < pcm.length / SR) tick = window.setTimeout(draw, 1000 / rate)
        } catch (e) {
          reject(e)
        }
      }
      draw()
    })
    if (!parts.length) throw Error('저장할 영상이 없습니다.')
    const mime = mimeType.split(';')[0]
    const data = await finalizeStream(new Blob(parts), mime, pcm.length / SR, signal, sink)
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
  writer?: ExportWriter,
) {
  if (
    typeof VideoEncoder !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    (await canEncodeAudio('opus', { sampleRate: SR, numberOfChannels: 1, bitrate: 128000 }))
  ) {
    try {
      return await mux(sources, settings, layout, pcm, signal, progress, writer)
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof ExportError) throw error
      await writer?.reset()
      console.info('기기 영상 녹화기로 재시도합니다.', error)
    }
  }
  // MediaRecorder encodes in real time and has no backpressure signal.
  // Bound the pixel rate on large frames. The audio clock is unchanged.
  const { width, height } = movieSize(layout, settings.aspect)
  const rate = width * height > 960 * 540 ? fps / 2 : fps
  try {
    return await streamMovie(sources, settings, layout, pcm, signal, progress, rate, writer)
  } catch (error) {
    signal.throwIfAborted()
    if (!(error instanceof ShortVideo)) throw error
    if (error.recording) {
      try {
        progress(0)
        return await redrawMovie(
          error.recording,
          sources,
          settings,
          layout,
          pcm.length / SR,
          signal,
          progress,
          writer,
        )
      } catch (redrawError) {
        signal.throwIfAborted()
        if (redrawError instanceof ExportError) throw redrawError
        await writer?.reset()
        console.info('기기 영상 녹화기로 재시도합니다.', redrawError)
      }
    }
    return streamMovie(sources, settings, layout, pcm, signal, progress, rate / 2, writer)
  }
}

export type TakeRequest = {
  choices: Choice[]
  sources: Sources
  settings: ReturnType<typeof movieSettings>
  language: typeof locale
  base: string
  pcm: Float32Array
  gate: number
}

// Run the lab's worker once for the whole batch. Retain the compact curves
// only if a movie with harmonic levels is among the selected formats.
async function measureTake(
  { sources, settings, language, gate, choices }: TakeRequest,
  signal: AbortSignal,
  progress: Progress,
): Promise<MovieTable> {
  const { student, guide } = sources
  const { spectrum, start } = settings
  const count = Math.ceil((student.samples.length * tableRate) / SR)
  const readings: MovieTable['readings'] = []
  const partials: MovieTable['partials'] = choices.some(
    (id) => id !== 'audio' && movieOptions[id].analysis === 'harmonics',
  )
    ? []
    : undefined
  const cells = (a: Acoustics | null) => (a ? acousticRows.map(([, value]) => value(a)) : undefined)
  const worker = new Worker(new URL('../audio/expert.worker.ts', import.meta.url), { type: 'module' })
  let abort: () => void
  await new Promise<void>((resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    const next = () => {
      progress(readings.length / count)
      if (readings.length === count) return resolve()
      const time = start + readings.length / tableRate
      const transfer: ArrayBuffer[] = []
      const parts = [guide, student].map((track) => analysisPart(track, time, gate, spectrum, transfer))
      worker.postMessage({ parts, n: spectrum.n }, transfer)
    }
    worker.onerror = worker.onmessageerror = () => reject(Error('분석 작업을 시작할 수 없습니다.'))
    worker.onmessage = ({ data }) => {
      if (data.error) return reject(Error(data.error))
      try {
        const [a, b] = data.results
        readings.push({ guide: cells(a), voice: cells(b) })
        partials?.push({ guide: movieSpectrum(a, spectrum), voice: movieSpectrum(b, spectrum) })
        next()
      } catch (error) {
        reject(error)
      }
    }
    next()
  }).finally(() => {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  })
  return {
    title: ui('음향 분석', language),
    labels: acousticRows.map(([key]) => term(key, language)),
    first: 0,
    readings,
    partials,
  }
}

export async function renderTake(
  request: TakeRequest,
  signal: AbortSignal,
  update: (status: Status) => void,
  writer?: ExportWriter,
) {
  const { choices, sources, settings, language, base, pcm } = request
  if (language !== 'ko') await prepareTranslations()
  signal.throwIfAborted()
  const measure = choices.some((id) => id !== 'audio' && movieOptions[id].analysis)
  const steps = choices.length + Number(measure)
  const table = measure
    ? await measureTake(request, signal, (v) =>
        update({ stage: ui('음향 분석', language), progress: v / steps }),
      )
    : undefined
  const files: Record<string, Uint8Array> = {}
  const tableOnly = table && { ...table, partials: undefined }
  let name = '',
    mime = ''
  for (const [index, id] of choices.entries()) {
    signal.throwIfAborted()
    const movie = id === 'audio' ? undefined : movieOptions[id]
    const title = movie ? term(movie.name, language) : ui('오디오', language)
    const progress = (v: number) =>
      update({
        stage:
          id === 'audio'
            ? ui('오디오 내보내기', language)
            : ui('{} 영상 내보내기', language).replace('{}', title),
        progress: (index + Number(measure) + v) / steps,
      })
    progress(0)
    if (id === 'audio' && writer) {
      let written = 0
      await writeWave(pcm, chunkSize, async (data) => {
        signal.throwIfAborted()
        await writer.write(data)
        written += data.byteLength
        progress(written / (44 + pcm.length * 2))
      })
    }
    const file = movie
      ? await videoFile(
          movie.analysis
            ? { ...sources, table: movie.analysis === 'harmonics' ? table : tableOnly }
            : sources,
          settings,
          movie.layout,
          pcm,
          signal,
          progress,
          writer,
        )
      : { data: writer ? undefined : wave(pcm), ext: 'wav', mime: 'audio/wav' }
    signal.throwIfAborted()
    name = exportFilename(base + '-' + title + '.' + file.ext)
    mime = file.mime
    if (writer) {
      if (file.data) await writer.write(file.data)
      await writer.seal(name)
    } else files[name] = file.data!
    progress(1)
  }
  if (choices.length > 1) {
    update({ stage: 'ZIP 파일로 묶는 중', progress: 1 })
    name = exportFilename(base + '.zip')
    mime = 'application/zip'
    if (!writer) {
      const { zipSync } = await import('fflate')
      signal.throwIfAborted()
      return { name, mime, data: zipSync(files, { level: 0 }) }
    }
  }
  if (writer) await writer.send({ operation: 'prepare' })
  return { name, mime, data: files[name] }
}

export async function downloadTake(
  s: Studio,
  choices: Choice[],
  signal: AbortSignal,
  aspect: MovieAspect = 'standard',
) {
  signal.throwIfAborted()
  const { student, guide, duet, lyrics } = s.song
  if (!student?.samples.length || !choices.length) throw Error('저장할 녹음과 형식을 선택하세요.')
  const request: TakeRequest = {
    choices,
    sources: { student, guide, duet, lyrics },
    settings: movieSettings(s, aspect),
    gate: s.prefs.gate,
    language: locale,
    base: (songTitle(s.song) || ui('녹음')) + (s.demo ? ui('-합성예시') : ''),
    pcm: takeMix(s.song, s.mix, s.offset),
  }
  if (!androidApp) {
    const file = await renderTake(request, signal, s.progress)
    signal.throwIfAborted()
    return saveFile(file.name, file.data, file.mime)
  }
  await withExport(s.processing?.token ?? crypto.randomUUID(), async (send) => {
    const transfer: Transferable[] = [request.pcm.buffer]
    if (taskPorts.has(signal) && choices.some((c) => c !== 'audio')) {
      // The transport retains its originals. Transfer only the graph inputs,
      // never the backing, unedited tracks, history or other Studio state.
      const copy = (track: typeof student) => {
        const samples = track.samples.slice()
        transfer.push(samples.buffer)
        return { samples, start: track.start, frames: track.frames }
      }
      request.sources = {
        student: copy(student),
        guide: guide && copy(guide),
        duet: duet && { frames: duet.frames, start: duet.start, samples: new Float32Array() },
        lyrics,
      }
    }
    const { name, mime } = await (choices.some((c) => c !== 'audio') && taskPorts.has(signal)
      ? serviceJob<{ name: string; mime: string }>(signal, 'export', request, s.progress, transfer)!
      : renderTake(request, signal, s.progress, new ExportWriter(send, signal)))
    signal.throwIfAborted()
    await s.prepareDownload(signal)
    await send({ operation: 'save', name, mime })
  })
}
