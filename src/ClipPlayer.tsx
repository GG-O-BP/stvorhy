import { ui } from './i18n/index.ts'
import { useRef, useState, type RefObject } from 'react'
import { Pause, Play, SlidersHorizontal } from 'lucide-react'
import { seconds } from './audio/core.ts'

export function ClipPlayer({
  url,
  label,
  player,
  autoPlay = false,
  playing,
}: {
  url: string
  label: string
  autoPlay?: boolean
  player?: RefObject<HTMLAudioElement | null>
  playing?: (on: boolean) => void
}) {
  const local = useRef<HTMLAudioElement>(null),
    ref = player ?? local
  const [on, change] = useState(false),
    [native, show] = useState(false),
    [failed, fail] = useState(false)
  const [time, at] = useState(0),
    [duration, measure] = useState(0)
  function toggle(active: boolean) {
    change(active)
    playing?.(active)
  }
  return (
    <>
      <audio
        aria-label={label}
        src={url || undefined}
        ref={ref}
        preload="metadata"
        autoPlay={autoPlay}
        hidden={!native}
        controls={native}
        onTimeUpdate={(e) => at(e.currentTarget.currentTime)}
        onDurationChange={(e) =>
          measure(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)
        }
        onPlay={(e) => {
          e.currentTarget
            .closest('.coach-box')
            ?.querySelectorAll('.workshop-film video')
            .forEach((el) => (el as HTMLVideoElement).pause())
          fail(false)
          toggle(true)
        }}
        onPause={() => toggle(false)}
        onEnded={() => toggle(false)}
        onError={() => fail(true)}
      />
      <div className="clip-transport" role="group" aria-label={label}>
        <button
          disabled={!url}
          aria-label={label + (on ? ' ' + ui('일시정지') : ' ' + ui('재생'))}
          onClick={() => {
            const el = ref.current!
            if (el.paused)
              void el.play().catch((e) => {
                if (e.name !== 'AbortError') fail(true)
              })
            else el.pause()
          }}
        >
          {on ? <Pause /> : <Play />}
        </button>
        <input
          type="range"
          aria-label={label + ' ' + ui('재생 위치')}
          min={0}
          step={0.01}
          max={duration || 1}
          disabled={!duration}
          value={Math.min(time, duration)}
          aria-valuetext={seconds(time, true) + ' / ' + seconds(duration, true)}
          onChange={(e) => {
            ref.current!.currentTime = e.target.valueAsNumber
            at(e.target.valueAsNumber)
          }}
        />
        <span>
          {seconds(time)} / {seconds(duration)}
        </span>
        <button
          aria-label={label + ' ' + ui('기기 기본 조작부')}
          title={ui('음량과 추가 재생 설정')}
          aria-expanded={native}
          onClick={() => show(!native)}
        >
          <SlidersHorizontal />
        </button>
      </div>
      {failed && (
        <small role="alert">{ui('소리를 재생할 수 없습니다. 파일과 기기 설정을 확인하세요.')}</small>
      )}
    </>
  )
}
