import { memo, useEffect, useRef } from 'react'
import { clamp } from './audio/core.ts'
import { attachPicture } from './audio/pictureSource.ts'
import type { SongBackground } from './library.ts'
import type { Studio } from './studio.ts'

// Native video stays underneath the transparent chart. The audio transport
// publishes the audible playhead (including output delay and count-in).
// Nothing on the audio path waits for a frame, a seek or a play promise.
export const PitchVideo = memo(function PitchVideo({
  s,
  source,
  opacity,
}: {
  s: Studio
  source: SongBackground
  opacity: number
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (source.image) {
      const img = photo.current!
      img.onload = () => {
        img.parentElement?.style.setProperty('--aspect', String(img.naturalWidth / img.naturalHeight))
      }
      const detach = attachPicture(img, source.file, () => {
        s.showBackground = false
        s.notify('영상이나 이미지 파일을 확인하세요.')
      })
      return () => {
        img.onload = null
        detach()
      }
    }
    const video = ref.current!
    const webkit = import.meta.env.TAURI_ENV_PLATFORM === 'linux'
    let disposed = false
    let lastTime = -Infinity
    let lastSeek = -Infinity
    let settledAt = -Infinity
    let streamed = false
    let preroll = 0.1
    let correction = 0
    const fail = () => {
      if (disposed || s.pitchBackground !== source || !s.showBackground) return
      s.showBackground = false
      s.notify('배경 영상을 재생할 수 없습니다.')
    }
    const resume = () => {
      if (webkit) silence()
      if (video.paused && (!video.ended || video.seeking))
        void video.play().catch((e) => {
          if (e.name !== 'AbortError') fail()
        })
    }
    const follow = () => {
      if (document.hidden || s.screenLocked || s.pitchBackground !== source || !s.showBackground) {
        if (!video.paused) video.pause()
        lastTime = -Infinity
        return
      }
      if (video.readyState < 1 || !video.duration) return
      const tempo = s.coach.tempo
      const t = source.start + (s.time - (s.song.guide?.start ?? 0)) * tempo
      const target = clamp(t, 0, video.duration)
      // seek() briefly stops and reschedules playback. Pausing a running
      // WebKit MSE pipeline in between forces a second decoder preroll.
      if (streamed && s.waiting && !s.mode && !video.paused && Math.abs(target - lastTime) > 0.1) return
      const continuing = streamed && s.mode === 'play' && !video.paused
      const running =
        !!s.mode && (s.time > s.start || continuing) && !s.conducting?.paused && t >= 0 && t < video.duration
      if (!running && !video.paused) video.pause()
      if (video.seeking) {
        if (running && streamed) resume()
        return
      }
      const error = target - video.currentTime
      const drift = Math.abs(error)
      const jump = target < lastTime || target - lastTime > 1
      lastTime = target
      // WebKitGTK can report the requested time at seeked while its new
      // frames are already advancing. Let the timestamp settle before a
      // drift correction starts another seek. Transport jumps bypass this.
      const elapsed = s.time - settledAt
      const moving = streamed && running && !video.paused
      if (moving && !jump && drift < 1 && elapsed >= 0 && elapsed < 0.2) return
      const speed = tempo * (s.conducting?.rate ?? 1)
      // Seek on a transport jump. Nudge small decoder drift back into sync
      // with hysteresis, without repeatedly decoding from the last keyframe.
      if (
        drift > (jump || !running ? 0.015 : streamed ? 0.15 : 0.18) &&
        (jump || target - lastSeek > (running ? 0.5 : 0))
      ) {
        // Changing playbackRate to correct drift flushes WebKitGTK's MSE
        // decoder. Instead compensate for its startup delay on a live seek,
        // refining the estimate from any persistent error after that seek.
        if (moving && !jump && elapsed < 2 && drift < 0.5)
          preroll = clamp(preroll + (0.8 * error) / speed, 0, 0.32)
        const ahead = moving ? Math.min(preroll * speed, (video.duration - target) / 2) : 0
        video.currentTime = target + ahead
        lastSeek = target
        settledAt = -Infinity
        correction = 0
      } else if (streamed || drift < 0.025 || !running) correction = 0
      else if (drift > 0.055) correction = Math.sign(error) * 0.06
      if (!running) return
      const rate = clamp(speed * (1 + correction), 0.25, 4)
      if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate
      resume()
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
    const seeked = () => {
      settledAt = s.time
      sync()
    }
    video.defaultMuted = video.muted = true
    // WebKitGTK can reset the mute flag while seeking or changing rate.
    // Keep its own gain at zero even during the volumechange event.
    const silence = () => {
      if (video.volume !== 0) video.volume = 0
      if (!video.muted) video.muted = true
    }
    if (webkit) {
      silence()
      video.addEventListener('volumechange', silence)
    }
    video.preservesPitch = false
    video.addEventListener('loadedmetadata', metadata)
    video.addEventListener('seeked', seeked)
    document.addEventListener('visibilitychange', sync)
    document.addEventListener('fullscreenchange', sync)
    // A seek publishes stop and destination in the same turn. Seeking the
    // old position first forces the decoder through a second keyframe run.
    let queued = false
    const unsubscribe = s.subscribe(() => {
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (!disposed) sync()
      })
    })
    const detach = attachPicture(video, source.file, fail, (active) => {
      streamed = active
    })
    return () => {
      disposed = true
      unsubscribe()
      document.removeEventListener('visibilitychange', sync)
      document.removeEventListener('fullscreenchange', sync)
      video.removeEventListener('loadedmetadata', metadata)
      video.removeEventListener('seeked', seeked)
      if (webkit) video.removeEventListener('volumechange', silence)
      video.pause()
      detach()
    }
  }, [s, source])
  return (
    <div className="pitch-video" aria-hidden="true" style={{ opacity }}>
      {source.image ? (
        <img alt="" ref={photo} />
      ) : (
        <video ref={ref} muted playsInline disablePictureInPicture disableRemotePlayback preload="auto" />
      )}
    </div>
  )
})
