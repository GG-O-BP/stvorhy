import type { SongBackground } from '../library.ts'
import { attachPicture } from './pictureSource.ts'

export function isPhoto(file: File) {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|bmp)$/i.test(file.name)
}

// Verify the replacement before touching the old library entry. Video is
// never played here, and its soundtrack stays out of the mixer.
export async function prepareBackground(file: File, signal: AbortSignal): Promise<SongBackground> {
  signal.throwIfAborted()
  const image = isPhoto(file)
  const source = image ? { file, start: 0 } : await (await import('./video.ts')).readPicture(file, signal)
  signal.throwIfAborted()
  const media = image ? new Image() : document.createElement('video')
  let detach: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => done(Error('영상이나 이미지 파일을 확인하세요.'))
      const timer = setTimeout(fail, 15_000)
      function done(error?: unknown) {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve()
      }
      function abort() {
        done(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      if (media instanceof HTMLVideoElement) {
        media.muted = media.defaultMuted = true
        media.preload = 'auto'
        media.onloadeddata = () => (media.videoWidth && media.videoHeight ? done() : fail())
      } else media.onload = () => done()
      detach = attachPicture(media, source.file, fail)
    })
  } finally {
    media.onload = null
    if (media instanceof HTMLVideoElement) media.onloadeddata = null
    detach?.()
  }
  return {
    file: source.file.slice(0, source.file.size, source.file.type),
    start: source.start,
    ...(image && { image: true }),
  }
}
