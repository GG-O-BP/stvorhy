import type { Layout } from './layout.ts'
import { SR, type Track } from '../audio/core.ts'
import type { Studio } from '../studio.ts'
import { fps, movieSettings, windowSources, type Block, type Packet, type Sources } from './movie.ts'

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
) {
  return new Promise<Movies>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./movie.worker.ts', import.meta.url), { type: 'module' })
    const movies: Movies = {}
    const { student } = sources
    const frames = student.frames
    let first = 0,
      bytes = 0,
      timer = 0
    function finish(error?: unknown) {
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
        return next()
      }
      const { layout, frames }: { layout: Layout; frames: Packet[] } = data
      for (const packet of frames) bytes += packet.data.byteLength
      // Long or slow takes can always be rendered from the saved source later.
      if (live && bytes > 64 * 1024 * 1024) return finish(Error('영상 임시 저장 한도'))
      const packets = (movies[layout] ??= [])
      packets.push(...frames)
    }
    function next() {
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
          sources: windowSources(sources, settings, first, end, head),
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

// Cache only silent video. Changing any mixer control after recording must not
// require re-recording or change the two visible traces.
export function recordMovies(s: Studio) {
  const { student, guide, lyrics } = s.song
  if (!student || typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') return
  captures.get(student)?.cancel.abort()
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
) {
  const { student, guide, lyrics } = sources
  const capture = captures.get(student)
  if (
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
    if (cached?.[layout]?.length === Math.ceil((student.samples.length * fps) / SR)) return cached[layout]
  }
  const movies = await render(sources, settings, [layout], signal, progress)
  return movies[layout]!
}
