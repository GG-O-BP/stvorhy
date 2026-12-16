import { ui, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { seconds } from '../audio/core.ts'
import { Pick } from './fields.tsx'

type Scene = [title: string, start: number, end: number, prompt: string]
const speech: Scene[] = [
  ['단어를 말할 때', 261.1, 267.05, 'father  /ˈfɑðɚ/　첫 모음과 약한 둘째 음절의 길이를 비교하세요.'],
  ['첫 모음을 노래할 때', 267.05, 282.8, 'fah  /fɑ/　말할 때와 노래할 때 모음이 시작되는 순간을 비교하세요.'],
  ['말에서 노래로', 261.1, 282.8, 'father → fah　단어를 한 번 읽고 같은 모음을 여러 음에 걸쳐 이어 보세요.'],
]
const scenes: Scene[] = [
  ['자세와 숨', 24.6, 70.8, '앉은 자세에서 첫 들숨 전후의 어깨 움직임을 비교하세요.'],
  ['허밍으로 내려오기', 70.85, 106.25, '첫 패턴을 듣고, 다음에 내려올 때 입을 다문 채 같은 음을 따라가세요.'],
  ['허밍의 울림 대조', 106.25, 172.69, '손으로 실을 당기는 동작 전후의 허밍을 번갈아 들어 보세요.'],
  ['이어지는 모음', 172.7, 219.6, '가수의 시범과 피아노만 나오는 차례를 구별해 보세요.'],
  ['말과 노래의 모음', 261.1, 282.8, speech[2][3]],
  ['짧은 음과 도약', 301.1, 339.9, '웃음처럼 짧게 끊은 음을 듣고 각 음이 시작되는 순간을 짚어 보세요.'],
  ['발음과 선율 연결', 365.1, 403.2, '첫 모음부터 마지막 모음까지 연결되는 선율을 들어 보세요.'],
  ['음색의 차이', 404.4, 438.7, '두 시범에서 모음의 밝기가 어떻게 바뀌는지 비교해 보세요.'],
  [
    '손동작으로 기억하기',
    467.7,
    513.25,
    '같은 동작을 반복하면서 소리의 어떤 특징을 기억하기 쉬웠는지 적어 보세요.',
  ],
  [
    '처음부터 끝까지',
    0,
    516.5,
    '내 음역과 맞는 대목만 골라 참여하세요. 영상 속 피아노는 원래 높이로 들립니다.',
  ],
]
export function WorkshopFilm({
  drill,
  diction = false,
  prefix = '영상 수업',
}: {
  drill?: number
  diction?: boolean
  prefix?: string
}) {
  const [expanded, expand] = useState(false)
  const start = diction ? 0 : ([1, 3, 5, 0, 7, 2, 6, 7][drill ?? 0] ?? 0)
  return (
    <details className="workshop-film" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        {diction ? ui('성악가의 말과 노래 · 영어') : term(prefix) + ' · ' + term(scenes[start][0])}
      </summary>
      {expanded && <Film chapters={diction ? speech : scenes} initial={start} />}
    </details>
  )
}
function Film({ chapters, initial }: { chapters: Scene[]; initial: number }) {
  const [index, select] = useState(initial),
    [repeat, loop] = useState(false)
  const [source, load] = useState(''),
    [error, warn] = useState(''),
    [playing, show] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const [title, a, z, prompt] = chapters[index]
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    // Seek inside a local object URL even on a cached response without HTTP byte ranges.
    void fetch('/lessons/warmup.webm', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const file = await r.blob()
        if (!controller.signal.aborted)
          load((url = URL.createObjectURL(file.slice(0, file.size, 'video/webm'))))
      })
      .catch(() => {
        if (!controller.signal.aborted) warn('영상 파일을 확인할 수 없습니다.')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [])
  useEffect(() => {
    const el = video.current
    if (!el) return
    el.pause()
    if (el.readyState >= 1) el.currentTime = a
  }, [a, index])
  useEffect(() => {
    const el = video.current
    if (!el || !playing) return
    let raf = 0
    function watch() {
      if (!el || el.paused) return
      if (el.currentTime >= z || el.currentTime < a - 0.05) {
        if (!repeat) {
          el.pause()
          return
        }
        el.currentTime = a
      }
      raf = requestAnimationFrame(watch)
    }
    raf = requestAnimationFrame(watch)
    return () => cancelAnimationFrame(raf)
  }, [a, z, playing, repeat])
  function play() {
    const el = video.current
    if (!el) return
    if (!el.paused) {
      el.pause()
      return
    }
    if (el.currentTime < a || el.currentTime >= z - 0.1) el.currentTime = a
    void el.play().catch((e) => {
      if (e.name !== 'AbortError') warn('이 기기의 영상 재생 설정을 확인하세요.')
    })
  }
  return (
    <>
      <Pick
        title={ui('시범 대목')}
        items={chapters.map((c) => c[0])}
        value={title}
        set={(t) => select(chapters.findIndex((c) => c[0] === t))}
      />
      <p>{term(prompt)}</p>
      {source && (
        <video
          ref={video}
          playsInline
          controls
          preload="metadata"
          src={source}
          aria-label={term(title) + ' ' + ui('영상 시범')}
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = a)}
          onError={() => warn('이 기기에서 WebM 영상을 열 수 없습니다.')}
          onPlay={(e) => {
            e.currentTarget
              .closest('.coach-box')
              ?.querySelectorAll('audio')
              .forEach((el) => el.pause())
            if (e.currentTarget.currentTime >= z - 0.02 || e.currentTarget.currentTime < a - 0.05)
              e.currentTarget.currentTime = a
          }}
          onPlaying={() => {
            show(true)
          }}
          onPause={() => show(false)}
          onEnded={(e) => {
            show(false)
            if (repeat) {
              e.currentTarget.currentTime = a
              void e.currentTarget.play().catch(() => {})
            }
          }}
        />
      )}
      {error && <small role="alert">{term(error)}</small>}
      <div className="tools">
        <button disabled={!source || !!error} onClick={play}>
          {playing ? ui('수업 영상 멈춤') : ui('수업 영상 재생')}
        </button>
        <button aria-pressed={repeat} onClick={() => loop(!repeat)}>
          {ui('이 대목 반복')}
        </button>
        <button
          disabled={!source}
          onClick={() => {
            if (video.current) video.current.currentTime = a
          }}
        >
          {ui('시작으로')}
        </button>
      </div>
      <small>
        {seconds(a)} – {seconds(z)}
        {'　'}
        {ui('영어 원음 · 원래 높이')}
        <br />
        Robert Kurth · U.S. Navy Band, <i>Vocal Warm-Up</i> (2021)
        <br />
        {ui('학습 지시와 구간은 Stvorhy에서 구성했습니다.')}
      </small>
    </>
  )
}
