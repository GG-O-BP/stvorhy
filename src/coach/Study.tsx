import { useState } from 'react'
import { Bookmark, ExternalLink } from 'lucide-react'
import { isTauri } from '@tauri-apps/api/core'
import { blankProgress, topics, type Progress } from './study.ts'
import { Box, Pick, type Props } from './fields.tsx'
import { drills } from '../audio/exercises.ts'
import { single } from './session.ts'
import { WorkshopFilm } from './WorkshopFilm.tsx'
import './study.css'

// No player, network preview or tracking on load. Only published, fixed video IDs.
export function Source({ id, label }: { id: string; label: string }) {
  const [copied, tell] = useState('')
  const url = 'https://www.youtube.com/watch?v=' + id
  return (
    <div className="study-link">
      {!isTauri() ? (
        <a href={url} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer">
          {label} <ExternalLink aria-hidden />
        </a>
      ) : (
        <span>{label}</span>
      )}
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            tell('복사했습니다.')
          } catch {
            tell(url)
          }
        }}
      >
        주소 복사
      </button>
      <small role="status">{copied}</small>
      {isTauri() && (
        <input aria-label="외부 영상 주소" readOnly value={url} onFocus={(e) => e.target.select()} />
      )}
    </div>
  )
}
function useStudy({ s }: Props, id: string) {
  const c = s.coach
  const list = c.book.study ?? []
  const row = list.find((p) => p.id === id) ?? blankProgress(id)
  function change(data: Partial<Progress>) {
    const all = c.book.study ?? []
    const latest = all.find((x) => x.id === id) ?? blankProgress(id)
    return c.update({ study: [{ ...latest, ...data }, ...all.filter((x) => x.id !== id)] })
  }
  return { row, change }
}
export function Notebook({ id, s }: { id: string } & Props) {
  const { row, change } = useStudy({ s }, id)
  return (
    <div className="study-note">
      <label>
        나의 관찰 · 비공개
        <textarea
          aria-label="나의 관찰"
          value={row.note}
          maxLength={2000}
          rows={2}
          placeholder="어떤 표현이 들렸나요? 내 노래에 적용해 볼 점을 적어 보세요."
          onChange={(e) => change({ note: e.target.value })}
        />
      </label>
      <button aria-pressed={row.saved} onClick={() => change({ saved: !row.saved })}>
        <Bookmark fill={row.saved ? 'currentColor' : 'none'} />
        {row.saved ? '책갈피 해제' : '책갈피 추가'}
      </button>
    </div>
  )
}
export function Study({ s }: Props) {
  const c = s.coach
  const notes = c.book.study ?? []
  const results = topics.map(
    (_, i) => notes.find((n) => n.id === 'topic-' + i) ?? blankProgress('topic-' + i),
  )
  const [i, set] = useState(() =>
    Math.max(
      0,
      results.findIndex((p) => p.correct === 0),
    ),
  )
  const [reveal, choose] = useState<number>()
  const topic = topics[i]
  const { row, change } = useStudy({ s }, 'topic-' + i)
  const pick = (k: number) => {
    set(k)
    choose(undefined)
  }
  const next = results
    .map((p, k) => ({ k, p }))
    .filter((x) => x.k !== i)
    .sort((a, b) => a.p.correct - b.p.correct || a.p.last - b.p.last)[0]
  const id = topic.clip
  return (
    <Box title="시범과 확인 문제">
      <div className="study-desk">
        <div className="study-top">
          <b>
            {results.filter((p) => p.correct).length} / {topics.length} 주제 정답
          </b>
          <span>
            {row.trials ? '이 주제 ' + row.trials + '회 응답 · 정답 ' + row.correct + '회' : '첫 확인 전'}
          </span>
        </div>
        <Pick
          title="발성 주제"
          value={topic.name}
          items={topics.map((t) => t.name)}
          set={(v) => pick(topics.findIndex((t) => t.name === v))}
        />
        {results.some((p) => p.saved) && (
          <div className="tools">
            {results.map(
              (p, k) =>
                p.saved && (
                  <button key={k} onClick={() => pick(k)}>
                    <Bookmark />
                    {topics[k].name}
                  </button>
                ),
            )}
          </div>
        )}
        <p className="study-goal">{topic.tip}</p>
        {id && (
          <>
            <Source
              key={id}
              id={id}
              label={i === 2 ? 'Trish Delaney-Brown · 입문 수업' : 'Aaron Matthew Lim · ' + topic.name}
            />
            <small>
              온라인 · YouTube에서 열립니다.{' '}
              {i === 2
                ? 'Estill Master Trainer의 공개 수업입니다.'
                : 'Intune Music의 2020년 공개 시범입니다. 강사는 2025년에 Estill Mentor & Course Instructor 자격을 취득했습니다.'}{' '}
              아래 문제와 지시는 이 앱에서 만든 연습입니다.
            </small>
          </>
        )}
        <WorkshopFilm prefix="내장 영상 · Robert Kurth" key={i} drill={topic.drill} />
        <div className="study-quiz">
          <strong>{topic.question}</strong>
          <div className="tools">
            {topic.pair.map((opt, k) => (
              <button
                key={opt}
                disabled={reveal != null}
                aria-pressed={reveal === k}
                onClick={() => {
                  if (
                    change({
                      trials: row.trials + 1,
                      correct: row.correct + Number(topic.answer === k),
                      last: Date.now(),
                    })
                  )
                    choose(k)
                }}
              >
                {opt}
              </button>
            ))}
          </div>
          {reveal != null && (
            <>
              <p role="status">
                <b>{reveal === topic.answer ? '맞았습니다. ' : '다시 들어 보세요. '}</b>
                {topic.why}
              </p>
              <div className="tools">
                <button onClick={() => choose(undefined)}>다시 풀기</button>
                <button onClick={() => pick(next.k)}>다음 복습 · {topics[next.k].name}</button>
              </div>
            </>
          )}
        </div>
        <Notebook s={s} id={row.id} />
        <small>음형은 합성 가이드입니다. 확인 문제는 개념만 다루며 가창 점수에 반영하지 않습니다.</small>
        <button
          className="primary"
          onClick={() => {
            c.drill(topic.drill)
            s.goal = topic.tip
            c.start({ ...single, echo: true, replay: true, intent: '따라 부르기' })
          }}
        >
          {drills[topic.drill].name} 듣고 녹음
        </button>
      </div>
    </Box>
  )
}
