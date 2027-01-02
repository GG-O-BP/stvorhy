import { memo, useEffect, useRef } from 'react'
import { clamp } from './audio/core.ts'
import type { SongVideo } from './library.ts'
import type { Studio } from './studio.ts'

// Native video stays underneath the transparent chart. The audio transport
// publishes the audible playhead (including output delay and count-in).
// Nothing on the audio path waits for a frame, a seek or a play promise.
export const PitchVideo = memo(function PitchVideo({
  s,
  source,
  left,
  right,
  height,
  opacity,
}: {
  s: Studio
  source: SongVideo
  left: number
  right: number
  height: number
  opacity: number
}) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current!
    const url = URL.createObjectURL(source.file)
    let disposed = false
    let lastTime = -Infinity
    let lastSeek = -Infinity
    let correction = 0
    const fail = () => {
      if (disposed || s.sourceVideo !== source || !s.showVideo) return
      s.showVideo = false
      s.notify('배경 영상을 재생할 수 없습니다.')
    }
    const follow = () => {
      if (document.hidden || s.screenLocked || s.sourceVideo !== source || !s.showVideo) {
        if (!video.paused) video.pause()
        lastTime = -Infinity
        return
      }
      if (video.readyState < 1 || !video.duration) return
      const tempo = s.coach.tempo
      const t = source.start + (s.time - (s.song.guide?.start ?? 0)) * tempo
      const target = clamp(t, 0, video.duration)
      const running = !!s.mode && s.time > s.start && !s.conducting?.paused && t >= 0 && t < video.duration
      if (!running && !video.paused) video.pause()
      if (video.seeking) return
      const error = target - video.currentTime
      const drift = Math.abs(error)
      const jump = target < lastTime || lastTime === -Infinity
      lastTime = target
      // Seek on a transport jump. Nudge small decoder drift back into sync
      // with hysteresis, without repeatedly decoding from the last keyframe.
      if (drift > (jump || !running ? 0.015 : 0.18) && (jump || target - lastSeek > (running ? 0.5 : 0))) {
        video.currentTime = target
        lastSeek = target
        correction = 0
      } else if (drift < 0.025 || !running) correction = 0
      else if (drift > 0.055) correction = Math.sign(error) * 0.06
      if (!running) return
      const rate = clamp(tempo * (s.conducting?.rate ?? 1) * (1 + correction), 0.25, 4)
      if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate
      if (video.paused && (!video.ended || video.seeking))
        void video.play().catch((e) => {
          if (e.name !== 'AbortError') fail()
        })
    }
    const sync = () => {
      // Some WebViews throw synchronously for an unsupported seek or rate.
      // Never let a media exception escape into the transport's listeners.
      try {
        follow()
      } catch {
        fail()
      }
    }
    const metadata = () => {
      if (!video.videoWidth || !video.videoHeight) return fail()
      video.parentElement?.style.setProperty('--aspect', String(video.videoWidth / video.videoHeight))
      sync()
    }
    video.defaultMuted = video.muted = true
    // WebKitGTK can reset the mute flag while seeking or changing rate.
    // Keep its own gain at zero even during the volumechange event.
    const silence = () => {
      if (video.volume !== 0) video.volume = 0
      if (!video.muted) video.muted = true
    }
    if (import.meta.env.TAURI_ENV_PLATFORM === 'linux') {
      silence()
      video.addEventListener('volumechange', silence)
    }
    video.preservesPitch = false
    video.addEventListener('loadedmetadata', metadata)
    video.addEventListener('seeked', sync)
    video.addEventListener('error', fail)
    document.addEventListener('visibilitychange', sync)
    const unsubscribe = s.subscribe(sync)
    video.src = url
    return () => {
      disposed = true
      unsubscribe()
      document.removeEventListener('visibilitychange', sync)
      video.removeEventListener('loadedmetadata', metadata)
      video.removeEventListener('seeked', sync)
      video.removeEventListener('error', fail)
      if (import.meta.env.TAURI_ENV_PLATFORM === 'linux') video.removeEventListener('volumechange', silence)
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
  }, [s, source])
  return (
    <div className="pitch-video" aria-hidden="true" style={{ left, right, height, opacity }}>
      <video ref={ref} muted playsInline disablePictureInPicture disableRemotePlayback preload="auto" />
    </div>
  )
})
