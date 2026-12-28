import { taskWorker } from '../audio/taskWorker.ts'
import type { Layout } from './layout.ts'
import { SR, type Track } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import {
  fps,
  movieCursor,
  movieSettings,
  windowSources,
  type Block,
  type Packet,
  type Sources,
} from './movie.ts'

type Consume = (frames: Packet[]) => Promise<void>
type Movies = Partial<Record<Layout, Packet[]>>
type Capture = {
  frames: Track['frames']
  guide?: Track
  lyrics: Studio['song']['lyrics']
  settings: Block['settings']
  result: Promise<Movies | undefined>
  cancel: AbortController
}
const captures = new WeakMap<Track, Capture>()

function render(
  sources: Sources,
  settings: Block['settings'],
  layouts: Layout[],
  signal: AbortSignal,
  progress?: (fraction: number) => void,
  live?: Studio,
  consume?: Consume,
) {
  return new Promise<Movies>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = taskWorker('movie', signal)
    const sent = movieCursor(layouts, !!live)
    const movies: Movies = {}
    const { student } = sources
    const frames = student.frames
    let first = 0,
      bytes = 0,
      timer = 0,
      closed = false
    function finish(error?: unknown) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      worker.terminate()
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(movies)
    }
    const abort = () => finish(signal.reason)
    signal.addEventListener('abort', abort)
    worker.onerror = (e) => finish(Error(e.message || '영상 인코더를 시작하지 못했습니다.'))
    worker.onmessageerror = () => finish(Error('영상 프레임을 읽지 못했습니다.'))
    worker.onmessage = ({ data }) => {
      if (data.error) return finish(Error(data.error))
      if (data.ready) {
        clearTimeout(timer)
        if (!consume) return next()
        const batch = movies[layouts[0]]
        if (!batch?.length) return finish(Error('누락된 영상 프레임'))
        delete movies[layouts[0]]
        // A worker may not produce the next block until audio, mux and any
        // pending file write for this block have all accepted their inputs.
        return void consume(batch).then(next, finish)
      }
      const { layout, frames }: { layout: Layout; frames: Packet[] } = data
      for (const packet of frames) bytes += packet.data.byteLength
      // Long or slow takes can always be rendered from the saved source later.
      if (live && bytes > 64 * 1024 * 1024) return finish(Error('영상 임시 저장 한도'))
      const packets = (movies[layout] ??= [])
      packets.push(...frames)
    }
    function next() {
      if (closed) return
      try {
        if (
          live &&
          (live.song.student !== student || student.frames !== frames || settings.start !== student.start)
        )
          return finish(Error('녹음 변경'))
        const recording = live?.mode === 'record'
        const head = recording ? live.head : student.samples.length
        const duration = head / SR
        // Wait for live pitch corrections. Never await a video frame in the input callback.
        if (recording && duration < first / fps + 1) {
          timer = window.setTimeout(next, 100)
          return
        }
        const end = Math.min(first + fps / 2, Math.ceil((head * fps) / SR))
        if (end <= first) return finish()
        progress?.(first / (duration * fps))
        const block: Block = {
          recording,
          first,
          end,
          duration,
          layouts,
          settings,
          sources: windowSources(sources, settings, first, end, head, sent),
        }
        const transfer = [block.sources.student.samples.buffer]
        if (block.sources.guide) transfer.push(block.sources.guide.samples.buffer)
        worker.postMessage(block, transfer)
        first = end
        timer = window.setTimeout(() => finish(Error('영상 인코더 응답 지연')), 30000)
      } catch (error) {
        finish(error)
      }
    }
    next()
  })
}

export function cancelMovies(student: Track) {
  captures.get(student)?.cancel.abort()
  captures.delete(student)
}

// Cache only silent video. Changing any mixer control after recording must not
// require re-recording or change the two visible traces.
export function recordMovies(s: Studio) {
  const { student, guide, lyrics } = s.song
  if (!student || typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') return
  cancelMovies(student)
  const cancel = new AbortController()
  const settings = movieSettings(s)
  const result = render(
    { student, guide, lyrics },
    settings,
    ['pitch', 'spectrum'],
    cancel.signal,
    undefined,
    s,
  ).catch(() => undefined)
  captures.set(student, { frames: student.frames, guide, lyrics, settings, result, cancel })
}

export async function moviePackets(
  sources: Sources,
  settings: Block['settings'],
  layout: Layout,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  consume: Consume,
) {
  const { student, guide, lyrics } = sources
  const capture = captures.get(student)
  if (
    !sources.table &&
    layout !== 'combined' &&
    capture &&
    capture.frames === student.frames &&
    capture.guide === guide &&
    capture.lyrics === lyrics &&
    JSON.stringify(capture.settings) === JSON.stringify(settings)
  ) {
    const cancel = () => capture.cancel.abort()
    signal.addEventListener('abort', cancel, { once: true })
    const cached = await capture.result
    signal.removeEventListener('abort', cancel)
    signal.throwIfAborted()
    const frames = cached?.[layout]
    if (frames?.length === Math.ceil((student.samples.length * fps) / SR)) {
      for (let i = 0; i < frames.length; i += fps / 2) {
        signal.throwIfAborted()
        await consume(frames.slice(i, i + fps / 2))
        progress(Math.min(1, (i + fps / 2) / frames.length))
      }
      return
    }
  }
  await render(sources, settings, [layout], signal, progress, undefined, consume)
}
