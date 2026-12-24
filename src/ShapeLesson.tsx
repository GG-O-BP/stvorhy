import { useMemo, useState, useEffect, type ReactNode } from 'react'
import { stretch } from './audio/mix.ts'
import { saveFile } from './audio/io.ts'
import { earExercise } from './earExercise.ts'
import {
  AudioLines,
  Download,
  Check,
  Music2,
  Ear,
  Square,
  Play,
  PenLine,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
} from 'lucide-react'
import type { Studio } from './studio.ts'
import { clamp, seconds } from './audio/core.ts'
import { slice, lessonWindow, shapePair, useAsGuide } from './lessonAudio.ts'
import { tr } from './coach/tools/catalog.ts'

function Key({
  name,
  go,
  children,
  cls,
  pressed,
  off,
}: {
  name: string
  go: () => void
  children: ReactNode
  cls?: string
  pressed?: boolean
  off?: boolean
}) {
  return (
    <button className={cls} aria-label={name} title={name} aria-pressed={pressed} disabled={off} onClick={go}>
      {children}
    </button>
  )
}
export function ShapeLesson({ s }: { s: Studio }) {
  const [{ bars, name }] = useState(() => lessonWindow(s))
  const end = name ?? tr('이 구간', 'Selection', '選択範囲')
  const close = () => s.open(null)
  const [amount, adjust] = useState(-6),
    [center, focus] = useState(0.52)
  const [blind, setBlind] = useState(false),
    [right, answer] = useState(0),
    [chosen, choose] = useState(-1)
  const [played, complete] = useState(0)
  const [playing, play] = useState(-1)
  const pcm = useMemo(() => slice(s.song.student, bars), [s.song.student, bars])
  const [pitch, setPitch] = useState(false)
  const [cents, shift] = useState(-40)
  const [result, setResult] = useState<{ pcm: Float32Array; cents: number; signal: Float32Array }>()
  const [failed, fail] = useState(false)
  const delta = pitch ? cents : amount
  useEffect(() => {
    fail(false)
    if (!pitch || !pcm || !cents) return
    let stale = false
    const timer = setTimeout(() => {
      void stretch(pcm, 1, cents / 100)
        .then((signal) => {
          if (!stale) setResult({ pcm, cents, signal })
        })
        .catch(() => {
          if (!stale) fail(true)
        })
    }, 100)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [pcm, pitch, cents])
  const shifted = result?.pcm === pcm && result?.cents === cents ? result.signal : undefined
  const pending = !!(pitch && cents && !shifted)
  const sounds = useMemo(
    () => pcm && shapePair(pcm, pitch ? 0 : amount, center, pitch ? shifted : undefined),
    [pcm, pitch, amount, center, shifted],
  )
  const canQuiz = useMemo(
    () => !pending && !!delta && !!sounds?.[1].some((v, i) => Math.abs(v - sounds[0][i]) > 0.0001),
    [sounds, pending, delta],
  )
  const rings = useMemo(
    () =>
      sounds?.map((samples) =>
        Array.from({ length: 176 }, (_, i) => {
          const a = Math.floor((i * samples.length) / 176),
            b = Math.floor(((i + 1) * samples.length) / 176)
          let peak = 0
          for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(samples[j]))
          return peak
        }),
      ),
    [sounds],
  )
  useEffect(() => {
    if (!s.mode && !s.waiting && !s.filtered) play(-1)
  }, [s.mode, s.waiting, s.filtered])
  const stop = () => {
    play(-1)
    if (s.mode) s.stop()
  }
  const listen = (k: number) => {
    if (s.waiting || !sounds || pending) return
    stop()
    if (playing === k) return
    play(k)
    s.playFiltered(sounds[blind && right === 0 ? 1 - k : k], bars, {
      rewind: true,
      onEnd: () => complete((x) => x | (1 << k)),
    })
  }
  function ask() {
    stop()
    setBlind(true)
    answer(Math.random() < 0.5 ? 0 : 1)
    choose(-1)
    complete(0)
  }
  const quiz = blind && chosen < 0,
    scale = rings ? 92 / Math.max(...rings.flat(), 0.0005) : 1
  if (!rings || !sounds || !rings[0].some((n) => n > 0.00001))
    return (
      <p>
        {tr(
          '이 구간에 들을 수 있는 소리가 없습니다.',
          'No audio in this selection.',
          '選択した区間に音声がありません。',
        )}
      </p>
    )
  return (
    <div className="r-tutor">
      <div className="r-line">
        <strong>{end}</strong>
        <small>
          {s.demo
            ? tr('합성 예시', 'Synthetic demo', '合成音声の例')
            : tr('이 기기에서만 듣기', 'Local recording', '端末内の録音')}
          　{seconds(bars[0], true)}
        </small>
      </div>
      {!blind && (
        <div className="r-switch">
          <Key
            name={tr('강약', 'Dynamics', '強弱')}
            pressed={!pitch}
            go={() => {
              stop()
              setPitch(false)
            }}
          >
            <AudioLines />
            dB
          </Key>
          <Key
            name={tr('음높이', 'Pitch', '音高')}
            pressed={pitch}
            go={() => {
              stop()
              setPitch(true)
            }}
          >
            <Music2 />
            ct
          </Key>
          <Key
            name={tr(
              '듣기 문제 저장 · 선택한 음성 포함',
              'Save listening quiz with audio',
              '音声を含む問題を保存',
            )}
            off={s.waiting || !canQuiz}
            go={() => {
              stop()
              void saveFile('Stvorhy-AB.html', earExercise(sounds, delta, pitch, s.demo), 'text/html').catch(
                s.error,
              )
            }}
          >
            <Download />
          </Key>
        </div>
      )}
      {quiz ? (
        <h2>
          {pitch
            ? cents < 0
              ? tr('어느 쪽이 더 낮게 들리나요?', 'Which sounds lower?', '低く聞こえるのはどちら？')
              : tr('어느 쪽이 더 높게 들리나요?', 'Which sounds higher?', '高く聞こえるのはどちら？')
            : amount < 0
              ? tr('어느 쪽이 더 작게 들리나요?', 'Which sounds softer?', '小さく聞こえるのはどちら？')
              : tr('어느 쪽이 더 크게 들리나요?', 'Which sounds louder?', '大きく聞こえるのはどちら？')}
        </h2>
      ) : (
        <>
          {pitch ? (
            <div className="r-tune">
              <svg viewBox="0 0 528 160" preserveAspectRatio="none" aria-hidden="true">
                {rings.map((points, i) => (
                  <g key={i} stroke={i ? '#dbff78' : '#9ea6a3'} opacity={i ? 1 : 0.6}>
                    {points.map((v, j) => {
                      const y = 80 - (i ? cents * 0.53 : 0),
                        r = v * scale * 0.21
                      return (
                        <path key={j} d={'M' + (3 * j + 1) + ' ' + (y - r) + 'v' + r * 2} strokeWidth="1.8" />
                      )
                    })}
                  </g>
                ))}
              </svg>
              <input
                aria-label={tr('음높이 조절', 'Pitch change', '音高の調節')}
                type="range"
                min="-100"
                max="100"
                step="5"
                disabled={blind || s.waiting}
                value={cents}
                onChange={(e) => {
                  stop()
                  shift(+e.currentTarget.value)
                }}
              />
            </div>
          ) : (
            <div
              className="r-curve"
              role="slider"
              aria-label={tr('강약 조절', 'Change dynamics', '強弱の調節')}
              aria-valuemin={-12}
              aria-valuemax={12}
              aria-valuenow={amount}
              tabIndex={blind ? -1 : 0}
              aria-readonly={blind}
              aria-valuetext={amount + ' dB · ' + Math.round(center * 100) + '%'}
              onKeyDown={(e) => {
                if (blind) return
                if (e.key.startsWith('Arrow')) e.preventDefault()
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  stop()
                  adjust(clamp(amount + (e.key === 'ArrowUp' ? 1 : -1), -12, 12))
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  stop()
                  focus(clamp(center + (e.key === 'ArrowRight' ? 1 : -1) * 0.035, 0.04, 0.96))
                }
              }}
              onPointerDown={(e) => {
                if (blind || s.waiting) return
                stop()
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                if (blind || !e.currentTarget.hasPointerCapture(e.pointerId)) return
                const z = e.currentTarget.getBoundingClientRect()
                focus(clamp((e.clientX - z.left) / z.width, 0.04, 0.96))
                adjust(clamp(Math.round(36 * (0.5 - (e.clientY - z.top) / z.height)), -12, 12))
              }}
            >
              <svg viewBox="0 0 528 240" preserveAspectRatio="none">
                {rings.map((arr, k) => (
                  <g
                    key={k}
                    stroke={k ? '#dbff78' : '#a1b3a5'}
                    strokeWidth={k ? 1.7 : 2.5}
                    opacity={k ? 0.9 : 0.45}
                  >
                    {arr.map((v, j) => (
                      <path key={j} d={'M' + (3 * j + 1) + ' ' + (120 - v * scale) + 'v' + 2 * v * scale} />
                    ))}
                  </g>
                ))}
              </svg>
              {!blind && (
                <div
                  className="r-grab"
                  style={{ left: 100 * center + '%', top: (0.5 - amount / 36) * 100 + '%' }}
                >
                  <ArrowUp />
                  <ArrowDown />
                </div>
              )}
              {s.mode === 'play' && (
                <i style={{ left: (100 * (s.time - bars[0])) / (bars[1] - bars[0]) + '%' }} />
              )}
            </div>
          )}
          <div className="r-line">
            <strong>
              {delta > 0 ? '+' : ''}
              {delta} {pitch ? 'ct' : 'dB'}
            </strong>
            {blind ? (
              <b>
                {chosen === right ? tr('맞았어요', 'Correct', '正解') : tr('바꾼 소리', 'Edited', '変更後')} ·{' '}
                {right === 0 ? 'A' : 'B'}
              </b>
            ) : (
              <small>
                {pitch
                  ? failed
                    ? tr('변환 실패', 'Could not shift', '変換失敗')
                    : pending
                      ? '…'
                      : '−100　↔　+100 ct'
                  : tr('↔ 위치　↕ 강약', '↔ Time　↕ Level', '↔ 位置　↕ 強弱')}
              </small>
            )}
          </div>
        </>
      )}
      <div className="r-ab">
        {[0, 1].map((k) => (
          <div key={k}>
            <button disabled={s.waiting || pending} onClick={() => listen(k)} aria-pressed={playing === k}>
              {playing === k ? <Square /> : <Play />}
              {blind ? 'AB'[k] : k ? tr('바꾼 소리', 'Edited', '変更後') : tr('원래', 'Original', '原音')}
            </button>
            {quiz && (
              <Key
                off={played !== 3 || s.waiting}
                name={'AB'[k] + tr(' 선택', ' · choose', ' を選択')}
                go={() => {
                  stop()
                  choose(k)
                }}
              >
                <Check />
              </Key>
            )}
          </div>
        ))}
      </div>
      <div className="r-line r-trio">
        {blind ? (
          <Key
            name={tr('돌아가서 편집', 'Edit again', '編集に戻る')}
            go={() => {
              stop()
              setBlind(false)
            }}
          >
            <PenLine />
          </Key>
        ) : (
          <Key name={tr('이 소절로 돌아가기', 'Back to phrase', 'フレーズへ戻る')} go={close}>
            <ArrowLeft />
          </Key>
        )}
        {!quiz && (
          <Key
            name={tr('바꾼 소리로 연습', 'Practice your edit', '変更した音で練習')}
            off={s.waiting || !canQuiz}
            go={() => {
              stop()
              close()
              useAsGuide(s, bars, sounds[1], name, pitch ? cents : 0)
            }}
          >
            <Music2 />
            {tr('따라 부르기', 'Sing along', '歌ってみる')}
          </Key>
        )}
        {quiz ? (
          <small>
            {tr(
              '두 소리를 들은 다음 고르세요.',
              'Listen to both before choosing.',
              '両方を聴いてから選んでください。',
            )}
          </small>
        ) : (
          <Key name={tr('가려 듣기', 'Blind test', '聴き比べ')} go={ask} off={!canQuiz || s.waiting}>
            <Ear />
            {blind ? tr('한 번 더', 'Again', 'もう一度') : tr('가려 듣기', 'Blind test', '聴き比べ')}
          </Key>
        )}
      </div>
    </div>
  )
}
