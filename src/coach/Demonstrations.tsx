import { takeTitle } from '../i18n/display.ts'
import { ui, term, locale } from '../i18n/index.ts'
import { flushSync } from 'react-dom'
import { useMemo, useRef, useState } from 'react'
import { analyze, mono } from '../audio/io.ts'
import { seconds, SR, type Song } from '../audio/core.ts'
import { Box, Pick, type Props } from './fields.tsx'
import { single } from './session.ts'

const singers = [
  ['f1', 'a', '소프라노 · 아'],
  ['f2', 'e', '소프라노 · 에'],
  ['m2', 'i', '테너 · 이'],
  ['f4', 'o', '소프라노 · 오'],
  ['m5', 'u', '바리톤 · 우'],
]
const styles = [
  [
    '롱톤과 강약',
    'long_straight',
    'long_messa',
    '곧은 소리',
    '메사 디 보체',
    '음량이 커졌다가 작아지는 동안 음높이 중심도 움직이는지 들어 보세요.',
  ],
  [
    '음계와 진동',
    'scales_straight',
    'scales_vibrato',
    '곧은 소리',
    '비브라토',
    '첫 음과 가장 높은 음의 진동이 시작되는 위치를 비교하세요.',
  ],
  [
    '도약과 음색',
    'arpeggios_straight',
    'arpeggios_breathy',
    '곧은 소리',
    '숨 섞인 소리',
    '도약 전후 모음의 선명도와 공기 소리가 바뀌는 곳을 짚어 보세요.',
  ],
]
export function Demonstrations({ s }: Props) {
  const [who, pick] = useState(singers[0][2]),
    [exercise, choose] = useState(styles[0][0])
  const [singer, vowel] = singers.find((x) => x[2] === who)!
  const [name, a, b, labelA, labelB, tip] = styles.find((x) => x[0] === exercise)!
  const player = useRef<HTMLAudioElement>(null)
  const [selected, listen] = useState(0)
  const [isPlaying, playing] = useState(false),
    [time, move] = useState(0),
    [length, measure] = useState(0)
  const paths = [a, b].map((m) => '/vocalset/' + [singer, m, vowel].join('_') + '.wav')
  const c = s.coach
  const labels = [labelA, labelB]
  const favorite = c.book.examples ?? []
  const path = paths[selected]
  const play = () =>
    void player.current?.play().catch((e) => {
      if (e.name !== 'AbortError') s.error(e)
    })
  const model = useMemo(() => c.records.filter((t) => t.role === '강사 시범'), [s.records, c.profile])
  const apply = async (echo: boolean) => {
    player.current?.pause()
    let available: Song | undefined
    const path = paths[selected]
    await s.task(async (signal) => {
      const response = await fetch(path, { signal })
      if (!response.ok) throw Error('내장 시범을 열지 못했습니다.')
      const pcm = await mono(await response.arrayBuffer(), signal)
      const result = await analyze(pcm, undefined, 'student', -65, signal, s.progress, s.notify)
      signal.throwIfAborted()
      const song = {
        name: who + ' · ' + name + ' · ' + labels[selected],
        kind: '전문 가수 시범',
        uid: 'VocalSet-1.2/' + path.split('/').pop(),
        duration: result.guide.length / SR,
        guide: { samples: result.guide, frames: result.frames, start: 0 },
      }
      c.practice(song, s.prefs.bpm)
      available = song
    }, '시범 음높이 분석')
    if (!available || s.song !== available) return
    if (echo) c.start({ ...single, echo: true, replay: true })
    else s.play()
  }
  return (
    <Box
      title={ui('전문 가수 시범실')}
      detail={ui(
        'VocalSet 1.2 · 실제 가수 5명, 13쌍의 원본 녹음. 같은 가수와 모음으로 두 표현을 번갈아 들어 보세요.',
      )}
    >
      <div className="fields">
        <Pick
          title={ui('성부와 모음')}
          value={who}
          items={singers.map((x) => x[2])}
          set={(v) => {
            pick(v)
            if (v === singers[3][2]) choose(styles[0][0])
          }}
        />
        <Pick
          title={ui('비교할 표현')}
          value={exercise}
          items={styles.slice(0, singer === 'f4' ? 1 : 3).map((x) => x[0])}
          set={choose}
        />
      </div>
      <p>{term(tip)}</p>
      <div className="tools">
        {labels.map((label, i) => (
          <button
            key={i}
            aria-pressed={selected === i}
            onClick={() => {
              const el = player.current!
              flushSync(() => listen(i))
              el.currentTime = 0
              play()
            }}
          >
            {i ? 'B' : 'A'}　{term(label)}
          </button>
        ))}
      </div>
      <audio
        ref={player}
        preload="metadata"
        hidden
        onPlay={() => playing(true)}
        onPause={() => playing(false)}
        onLoadedMetadata={(e) => measure(e.currentTarget.duration)}
        onEmptied={() => {
          playing(false)
          move(0)
          measure(0)
        }}
        onTimeUpdate={(e) => move(e.currentTarget.currentTime)}
        aria-label={ui('가수 시범') + ' ' + term(labels[selected])}
        src={paths[selected]}
      />
      <div className="demo-transport">
        <button onClick={() => (isPlaying ? player.current?.pause() : play())}>
          {isPlaying ? ui('일시정지') : ui('재생')}
        </button>
        <input
          aria-label={ui('시범 재생 위치')}
          type="range"
          min={0}
          max={length || 1}
          step={0.01}
          value={time}
          onChange={(e) => {
            player.current!.currentTime = +e.target.value
            move(+e.target.value)
          }}
        />
        <small>
          {seconds(time)} / {seconds(length)}
        </small>
      </div>
      <button
        aria-pressed={favorite.includes(path)}
        onClick={() =>
          c.update({
            examples: favorite.includes(path) ? favorite.filter((x) => x !== path) : [...favorite, path],
          })
        }
      >
        {favorite.includes(path) ? ui('도움 된 시범에서 빼기') : ui('도움 된 시범으로 기억')}
      </button>
      {favorite.length > 0 && (
        <details>
          <summary>
            {ui('다시 들을 시범 ·')} {favorite.length}
          </summary>
          {favorite.map((v) => {
            const file = v.split('/').pop()!,
              person = singers.find((x) => file.startsWith(x[0] + '_')),
              pair = styles.find((x) => file.includes(x[1]) || file.includes(x[2]))
            if (!person || !pair) return null
            const i = file.includes(pair[1]) ? 0 : 1
            return (
              <button
                key={v}
                onClick={() => {
                  flushSync(() => {
                    pick(person[2])
                    choose(pair[0])
                    listen(i)
                  })
                  play()
                }}
              >
                {term(person[2])} · {term(pair[0])} · {term(pair[3 + i])}
              </button>
            )
          })}
        </details>
      )}
      <div className="tools">
        <button onClick={() => void apply(false)}>{ui('선택한 시범 그래프 열기')}</button>
        <button onClick={() => void apply(true)}>{ui('시범 듣고 모사 녹음')}</button>
      </div>
      <details>
        <summary>{ui('출처와 사용 조건')}</summary>
        <p>
          Julia Wilkins, Prem Seetharaman, Alison Wahl, Bryan Pardo · Northwestern University · 2018 · CC BY
          4.0
          <br />
          doi.org/10.5281/zenodo.1442513
          <br />
          {ui('원본 중 발췌 ·')} {paths[selected].split('/').pop()} {ui('· 연습 질문은 앱에서 작성했습니다.')}
        </p>
        <a href="/vocalset/NOTICE.txt" download>
          {ui('출처·라이선스 목록 저장')}
        </a>
      </details>
      {model.length > 0 && (
        <details>
          <summary>
            {ui('이 수강생의 강사 시범 ·')} {model.length}
            {ui('개')}
          </summary>
          {model.map((r) => (
            <button key={r.id} onClick={() => void s.recall(r)}>
              {takeTitle(r)} · {new Date(r.created).toLocaleString(locale)}
            </button>
          ))}
        </details>
      )}
    </Box>
  )
}
