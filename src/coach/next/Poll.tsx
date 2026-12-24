import { createContext, useState } from 'react'
import { label, tr } from '../tools/catalog.ts'
import type { Room } from '../room.ts'
import { Check } from '../fields.tsx'

export const ClassroomJoin = createContext<((teacher: boolean) => void) | null>(null)
const questions = [
  '어느 박이 가장 어려웠나요?|Which beat was hardest?|どの拍が最も難しかったですか？',
  '어떤 리듬이 들렸나요?|Which rhythm did you hear?|どのリズムが聞こえましたか？',
]
const options = (q: number) =>
  q === 0
    ? ['1', '2', '3', '4'].map((v) => v + tr('박', ' beat', '拍目'))
    : ['♩　♩', '♪ ♪　♩', '♩　♪ ♪', '♪ ♪　♪ ♪']

export function PollInfo() {
  return (
    <small>
      {tr(
        '학생이 동의하고 누른 선택 번호와 이번 질문용 임시 번호만 강사 기기에 보냅니다. 같은 브라우저의 중복은 한 번만 셉니다. 다섯 명 미만이면 분포를 숨기고, 소수 응답은 유추하기 어려우도록 함께 가립니다.',
        'Only your choice and a temporary question ID go to the teacher on opt-in. Repeat tabs count once. Distribution requires five unique browsers. Small groups and revealing totals are hidden.',
        '同意して押した選択番号とこの質問用の一時番号だけを先生の端末に送ります。同一ブラウザは1回。5人未満と推測できる少数回答は非表示。',
      )}
    </small>
  )
}
function Answer({ r }: { r: Room }) {
  const [yes, allow] = useState(false),
    [error, warn] = useState(false)
  const x = r.poll!
  if (x.selected != null)
    return (
      <strong>
        {tr(
          '응답을 보냈습니다. 마감까지 기다리세요.',
          'Sent. Waiting for the poll to close.',
          '送信しました。締め切りまでお待ちください。',
        )}
      </strong>
    )
  return (
    <>
      <PollInfo />
      <Check
        title={tr('익명 집계에 참여', 'Join anonymous tally', '匿名集計に参加')}
        value={yes}
        set={allow}
      />
      <div className="tools">
        {options(x.question).map((word, i) => (
          <button key={i} disabled={!yes} onClick={() => warn(!r.vote(i))}>
            {word}
          </button>
        ))}
      </div>
      {error && (
        <small role="alert">
          {tr(
            '연결과 브라우저 저장 권한을 확인하세요.',
            'Check the connection and browser storage.',
            '接続とブラウザの保存権限を確認。',
          )}
        </small>
      )}
    </>
  )
}
export function PollPanel({ r }: { r: Room }) {
  const x = r.poll
  const state = r.tally?.summary() ?? r.summary
  const [kind, choose] = useState(0)
  const subject = tr('익명 응답', 'Anonymous poll', '匿名回答')
  if (!r.host && !x) return null
  if (!r.present.length) return null
  return (
    <section className="coach-box class-poll" aria-label={subject}>
      <h3>{subject}</h3>
      {x && <strong>{label(questions[x.question])}</strong>}
      {state && r.host && (
        <small aria-live="polite">
          {tr('응답', 'Responses', '回答')} {state.responded} · {tr('중복', 'Duplicates', '重複')}{' '}
          {state.duplicates} · {tr('미응답', 'No response', '未回答')} {state.pending}
        </small>
      )}
      {x?.result && (
        <div aria-live="polite" className="distribution">
          {x.result.some((n) => n > 0) ? (
            options(x.question).map((word, i) => {
              const n = x.result![i]
              return (
                <div key={i}>
                  <span>{word}</span>
                  {n > 0 ? (
                    <>
                      <meter max={Math.max(...x.result!)} min={0} value={n} aria-label={word} />
                      <b>{n}</b>
                    </>
                  ) : (
                    <span>—</span>
                  )}
                </div>
              )
            })
          ) : (
            <small>
              {tr(
                '표본 보호를 위해 분포를 표시하지 않습니다.',
                'Distribution withheld to protect small groups.',
                '少数回答の保護のため分布を非表示。',
              )}
            </small>
          )}
          <small>
            {tr(
              '— 응답 없음 또는 비공개 · 지연 시간은 평가하지 않습니다.',
              '— Hidden or no votes. No timing score.',
              '— 非公開または回答なし。遅延は評価対象外。',
            )}
          </small>
        </div>
      )}
      {x && !r.host && !x.result && <Answer key={x.id} r={r} />}
      {r.host &&
        (r.tally ? (
          <button onClick={() => r.finishPoll()}>
            {tr('응답 마감·분포 보기', 'Close and show distribution', '締め切って分布を見る')}
          </button>
        ) : (
          <>
            <label>
              {tr('보낼 질문', 'Question', '送る質問')}
              <select
                aria-label={tr('보낼 질문', 'Question', '送る質問')}
                value={kind}
                onChange={(e) => choose(+e.target.value)}
              >
                {questions.map((q, i) => (
                  <option key={i} value={i}>
                    {label(q)}
                  </option>
                ))}
              </select>
            </label>
            <div>{options(kind).join('　/　')}</div>
            <button disabled={!!r.pending} onClick={() => r.openPoll(kind)}>
              {tr('전원에게 질문 보내기', 'Ask everyone', '全員に質問を送る')}
            </button>
            <PollInfo />
          </>
        ))}
    </section>
  )
}
