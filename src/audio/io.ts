import { isTauri, invoke } from '@tauri-apps/api/core'
import { SR, type Frame } from './core.ts'

export type AudioSource = File | { videoId: string }

export async function readSource(source: AudioSource, signal: AbortSignal) {
  if (source instanceof File) return source
  const id = source.videoId
  if (isTauri()) return await invoke<ArrayBuffer>('youtube_audio', { id })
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
export type Status = { stage: string; progress: number }
export function analyze(
  left: Float32Array,
  right: Float32Array | undefined,
  split: boolean,
  gate: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
  warn: (msg: string) => void,
  quick = false,
  adjust?: { tempo: number; key: number; bed?: Float32Array },
) {
  return new Promise<{ guide: Float32Array; backing?: Float32Array; frames: Frame[] }>((ok, fail) => {
    const worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' })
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
      if (data.warning) warn(data.warning)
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
    worker.postMessage(
      { split, left, right, gate, quick, ...adjust },
      right ? [left.buffer, right.buffer] : [left.buffer],
    )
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
