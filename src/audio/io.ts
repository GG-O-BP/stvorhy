import { Channel, isTauri, invoke } from '@tauri-apps/api/core'
import { SR, type Frame, type GuidePitch, type Cue, type LyricLanguage } from './core.ts'

export type AudioSource = File | { videoId: string }

export type Download = { stage: string; percent: number }

export async function readYoutube(id: string, signal: AbortSignal, update: (state: Download) => void) {
  if (isTauri()) {
    const progress = new Channel<Download>(update)
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const cancel = () => {
        void invoke('cancel_youtube', { token: progress.id }).catch(console.warn)
        reject(signal.reason)
      }
      signal.addEventListener('abort', cancel, { once: true })
      invoke<ArrayBuffer>('youtube_audio', { id, progress })
        .then(resolve, reject)
        .finally(() => {
          // Late native progress must not put the UI back in the download stage.
          progress.onmessage = () => {}
          signal.removeEventListener('abort', cancel)
        })
    })
  }
  const response = await fetch('/api/youtube', { method: 'POST', headers: { 'x-video-id': id }, signal })
  if (!response.ok) throw Error((await response.text()).slice(0, 150) || 'YouTube 연결을 확인하세요.')
  if (response.headers.get('content-type')?.includes('text/html'))
    throw Error('앱 또는 로컬 서버에서 연결하세요.')
  return response.arrayBuffer()
}
export async function decode(data: ArrayBuffer | File, signal?: AbortSignal) {
  let buffer: AudioBuffer | undefined
  if (
    data instanceof File &&
    (data.type.startsWith('video/') || /\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(data.name))
  ) {
    try {
      buffer = await (await import('./video.ts')).readVideo(data, signal)
    } catch (e) {
      signal?.throwIfAborted()
      console.info('기본 미디어 디코더로 재시도합니다.', e)
    }
  }
  if (!buffer) {
    const ctx = new OfflineAudioContext(2, 1, SR)
    try {
      buffer = await ctx.decodeAudioData(data instanceof File ? await data.arrayBuffer() : data)
    } catch {
      throw Error('이 기기에서 오디오를 해석할 수 없습니다. 다른 형식이나 WAV 파일을 사용하세요.')
    }
  }
  signal?.throwIfAborted()
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : undefined
  return { left, right }
}
export async function mono(data: ArrayBuffer | File, signal: AbortSignal) {
  const { left, right } = await decode(data, signal)
  if (right) for (let i = 0; i < left.length; i++) left[i] = 0.5 * (left[i] + right[i])
  return left
}
export type Status = {
  stage: string
  progress: number
  downloads?: (Download & { name: string })[]
}
export function analyze(
  left: Float32Array,
  right: Float32Array | undefined,
  mode: 'split' | 'solo' | 'student' | { tempo: number; key: number; bed?: Float32Array; pitch?: GuidePitch },
  gate: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
  warn: (msg: string) => void,
  quick = false,
) {
  return runWorker<{ guide: Float32Array; backing?: Float32Array; frames: Frame[]; pitch?: GuidePitch }>(
    new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' }),
    signal,
    progress,
    (worker) =>
      worker.postMessage(
        { left, right, gate, quick, ...(typeof mode === 'string' ? { mode } : mode) },
        right ? [left.buffer, right.buffer] : [left.buffer],
      ),
    warn,
  )
}
export function adjustBacking(
  samples: Float32Array,
  tempo: number,
  key: number,
  signal: AbortSignal,
  progress: (state: Status) => void,
) {
  return runWorker<{ backing: Float32Array }>(
    new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' }),
    signal,
    progress,
    (worker) => worker.postMessage({ backingOnly: samples, tempo, key }),
  )
}
export async function recognizeLyrics(
  guide: Float32Array,
  language: LyricLanguage,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  const duration = guide.length / SR
  const { cues } = await runWorker<{ cues: Cue[] }>(
    new Worker(new URL('./lyrics.worker.ts', import.meta.url), { type: 'module' }),
    signal,
    progress,
    (worker, start) => {
      progress({ stage: '가이드 한글 발음 분석', progress: start / duration })
      const end = Math.min(start + 12, duration)
      const first = (start - 1) * SR,
        last = Math.round((end + 1) * SR)
      const samples = new Float32Array(last - first)
      samples.set(guide.subarray(Math.max(0, first), last), Math.max(0, -first))
      worker.postMessage({ samples, start, end, duration, language }, [samples.buffer])
    },
  )
  if (!cues.length) throw Error('가이드에서 발음을 찾지 못했습니다. 발음 설정에서 직접 입력할 수 있어요.')
  return { language, cues }
}
function runWorker<T>(
  worker: Worker,
  signal: AbortSignal,
  progress: (s: Status) => void,
  send: (worker: Worker, start: number) => void,
  warn?: (msg: string) => void,
) {
  return new Promise<T>((ok, fail) => {
    const cancel = () => {
      worker.terminate()
      fail(new DOMException('취소', 'AbortError'))
    }
    if (signal.aborted) {
      cancel()
      return
    }
    signal.addEventListener('abort', cancel, { once: true })
    function close() {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    worker.onmessage = ({ data }) => {
      if (data.stage) progress(data)
      if (data.warning) warn?.(data.warning)
      if (data.next != null) send(worker, data.next)
      if (data.error) {
        close()
        fail(Error(data.error))
      }
      if (data.done) {
        close()
        ok(data)
      }
    }
    worker.onerror = () => {
      close()
      fail(Error('분석 작업을 시작할 수 없습니다.'))
    }
    send(worker, 0)
  })
}
export async function saveFile(name: string, data: Uint8Array, mime: string) {
  name = name.replace(/[\\/:*?"<>|]/g, '_')
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const path = await save({
      defaultPath: name,
      filters: [{ name: mime, extensions: [name.split('.').at(-1)!] }],
    })
    if (path) await writeFile(path, data)
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mime }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
