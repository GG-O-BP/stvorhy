import { useState } from 'react'
import { Box, Check, Pick, type Props } from './fields.tsx'
import { keyLabel } from './keys.ts'
import { single } from './session.ts'
import { piano } from './piano.ts'
import {
  modes,
  question,
  practiceRange,
  correct,
  candidate,
  recordAnswer,
  answerFor,
  intervalName,
  labels,
  type Mode,
  type EarTurn,
} from './ear.ts'
import './ear.css'

export function Ear({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [mode, setMode] = useState<Mode>('높낮이')
  const [notes, set] = useState<number[]>([])
  const [answer, reveal] = useState<EarTurn>()
  const [blind, hide] = useState(false)
  const [pending, wait] = useState(false)
  const harmonic = mode === '화성 간격'
  const name = (n: number) => keyLabel(n, c.naming)
  const range = practiceRange(b.comfort)
  const play = (ns: number[], chord = harmonic) => void c.tones(ns, chord).catch(s.error)
  const ask = async (repeat?: EarTurn) => {
    wait(true)
    try {
      const ns = question(mode, b.ear, range, Math.random, repeat)
      await c.tones(ns, harmonic)
      set(ns)
      reveal(undefined)
    } catch (e) {
      s.error(e)
    } finally {
      wait(false)
    }
  }
  const recent = b.ear.recent?.filter((t) => t.mode === mode) ?? []
  const missing = recent.find(
    (t) =>
      !correct(t) &&
      !recent
        .slice(0, recent.indexOf(t))
        .some((other) => answerFor(mode, other.notes) === answerFor(mode, t.notes)),
  )
  const choices =
    mode === '높낮이'
      ? labels
      : Array.from({ length: Math.min(12, range[1] - range[0]) + 1 }, (_, i) => i + '반음')
  const explain = (i: number) => (mode === '높낮이' ? labels[i] : intervalName(i))
  const describe = (ns: number[]) => ns.map(name).join(harmonic ? ' + ' : ' → ')
  const retry = answer && Math.abs(notes[1] - notes[0]) < range[1] - range[0]
  const sing = () => {
    c.practice(
      piano(
        notes.map((note, i) => ({ note, start: i * 0.6 + 0.24, end: i * 0.6 + 0.8 })),
        '청음 · ' + mode,
        s.prefs.a4,
        'ear-' + mode + '-' + notes.join('-'),
      ),
      100,
    )
    c.start({
      ...single,
      echo: true,
      replay: !blind,
      stage: blind ? '화면 숨김' : undefined,
      aid: blind ? '청음 · 가림' : '청음 · 표시',
      intent: mode + ' 모사',
    })
  }
  return (
    <Box
      title="청음과 따라 부르기"
      detail={'듣기 정답 ' + b.ear.correct + ' / ' + b.ear.done + ' · 발성 기록과 따로 저장합니다.'}
    >
      <Pick
        title="문제"
        items={[...modes]}
        value={mode}
        set={(v) => {
          c.stopTone?.()
          setMode(v as Mode)
          set([])
          reveal(undefined)
        }}
      />
      <small>
        {b.comfort ? '내 음역' : '기본 음역'}　{name(range[0])} – {name(range[1])}
        {recent.length > 0
          ? '　·　' + mode + ' 최근 ' + recent.filter(correct).length + ' / ' + recent.length
          : ''}
      </small>
      <div className="tools">
        <button className="primary" disabled={pending} onClick={() => void ask()}>
          새 문제 듣기
        </button>
        {!!notes.length && (
          <button disabled={pending} onClick={() => play(notes)}>
            다시 듣기
          </button>
        )}
        {!notes.length && missing && (
          <button disabled={pending} onClick={() => void ask(missing)}>
            틀린 문제 변형
          </button>
        )}
      </div>
      {notes.length === 2 && !answer && (
        <div className={'ear-answers' + (mode === '높낮이' ? ' direction' : '')}>
          {choices.map((text, chosen) => (
            <button
              disabled={pending}
              key={chosen}
              onClick={() => {
                const turn = { mode, notes, chosen }
                if (c.update({ ear: recordAnswer(b.ear, turn) })) reveal(turn)
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {answer && (
        <div className="ear-result">
          <b role="status">{correct(answer) ? '정답' : '정답은 ' + explain(answerFor(mode, notes))}</b>
          {!correct(answer) && (
            <button onClick={() => play(candidate(answer))} aria-label="내가 고른 소리 듣기">
              <span>내 선택　{explain(answer.chosen)}</span>
              <strong>{describe(candidate(answer))}</strong>
            </button>
          )}
          <button onClick={() => play(notes)} aria-label="문제의 소리 듣기">
            <span>문제　{explain(answerFor(mode, notes))}</span>
            <strong>{describe(notes)}</strong>
          </button>
          {harmonic && <button onClick={() => play(notes, false)}>두 음을 차례로 듣기</button>}
          {retry && (
            <button disabled={pending} onClick={() => void ask(answer)}>
              다른 시작음으로 같은 간격
            </button>
          )}
        </div>
      )}
      {!!notes.length && (
        <>
          {harmonic && <small>화음을 확인한 뒤에는 두 음을 차례로 따라 부릅니다.</small>}
          <Check title="음정 화면을 가리고 기억해서 부르기" value={blind} set={hide} />
          <button onClick={sing}>듣고 무반주로 재현</button>
        </>
      )}
    </Box>
  )
}
