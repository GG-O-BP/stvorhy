import { useRef, useState, useMemo } from 'react'
import { SR, type Segment } from '../../audio/core.ts'
import { stretch } from '../../audio/mix.ts'
import { excerpt } from '../listening.ts'
import { Num, Check, Field } from '../fields.tsx'
import { record } from '../tools/Next.tsx'
import { tr } from '../tools/catalog.ts'
import { type ToolProps, context, span, Choose } from '../tools/shared.tsx'
import { useStudentScreen } from './StudentScreen.tsx'
import {
  phraseRows,
  slide,
  defaultPlan,
  turnSlide,
  partitionTurns,
  validPlan,
  type Turn,
  type TurnPlan,
} from './classroom.ts'

function Presentation(p: ToolProps) {
  const { r, s, player } = p,
    { song, guide, go } = context(p)
  const rows = useMemo(() => phraseRows(song, r), [song, song.lyrics, r[0], r[1]])
  const [index, select] = useState(0),
    [goal, write] = useState(''),
    [permit, allow] = useState(false)
  const [rate, speed] = useState(100),
    [delay, wait] = useState(2),
    [busy, pending] = useState(false)
  const timer = useRef(0),
    generation = useRef(0)
  const stop = () => {
    generation.current++
    clearTimeout(timer.current)
    player.stop()
    pending(false)
  }
  const screen = useStudentScreen(p, stop)
  const i = Math.min(index, rows.length - 1),
    row = rows[i],
    current = slide(row.line, goal, permit)
  const start = (at: number, one: boolean) => {
    stop()
    const next = rows[at]
    select(at)
    screen.present(slide(next.line, goal, permit), one)
  }
  const show = (at: number) => {
    if (screen.state !== 'off') start(at, screen.state === 'local')
    else {
      stop()
      select(at)
    }
  }
  const move = (
    <>
      <button disabled={i === 0} onClick={() => show(i - 1)}>
        {tr('이전 순서', 'Previous', '前へ')}
      </button>
      <button disabled={i + 1 >= rows.length} onClick={() => show(i + 1)}>
        {tr('다음 순서', 'Next', '次へ')}
      </button>
    </>
  )
  const play = async () => {
    if (busy || player.playing) return stop()
    const token = ++generation.current
    pending(true)
    try {
      const clip = guide && excerpt(guide, [row.start, row.end])
      if (!clip?.length) {
        pending(false)
        return
      }
      const samples = await stretch(clip, rate / 100, 0)
      if (token !== generation.current) return
      timer.current = window.setTimeout(() => {
        if (token !== generation.current || s.liveOn) return
        pending(false)
        player.play(tr('학생용 가이드', 'Student guide', '生徒用ガイド'), [samples], [0, samples.length / SR])
      }, delay * 1000)
    } catch (e) {
      if (token === generation.current) {
        pending(false)
        s.error(e)
      }
    }
  }
  const playButton = guide && row.end - row.start <= 120 && (
    <button onClick={() => void play()}>
      {busy || player.playing
        ? tr('■ 중지', '■ Stop', '■ 停止')
        : tr('▶ 가이드 시작', '▶ Play guide', '▶ ガイド再生')}
    </button>
  )
  return (
    <>
      <div className="tool-callout">
        <small>
          {tr('학생에게 보일 내용', 'Student preview', '生徒に見える内容')} · {i + 1}/{rows.length}
        </small>
        <strong lang="ja">{current.line || '—'}</strong>
        {current.target && <p>{current.target}</p>}
      </div>
      {rows.length > 1 && (
        <Choose
          name={tr('다음에 보여 줄 대목', 'Choose a cue', '次に表示する行')}
          value={String(i)}
          items={rows.map((x, j) => [String(j), String(j + 1) + ' · ' + x.line.slice(0, 56)])}
          set={(v) => {
            screen.blank()
            select(+v)
          }}
        />
      )}
      {!row.line && (
        <div className="tools">
          {go('JP')}
          {go('N033')}
        </div>
      )}
      <Field
        title={tr('학생에게 전할 목표', 'Student-facing goal', '生徒用の目標')}
        value={goal}
        set={(v) => {
          screen.blank()
          allow(false)
          write(v.slice(0, 100))
        }}
      />
      <Check
        title={tr('이 목표도 공개', 'Also show this goal', 'この目標も表示')}
        value={permit}
        set={(v) => {
          screen.blank()
          allow(v)
        }}
      />
      <div className="fields">
        <Num
          title={tr('가이드 속도 (%)', 'Guide speed (%)', 'ガイド速度 (%)')}
          value={rate}
          min={50}
          max={150}
          set={(v) => {
            stop()
            speed(v)
          }}
        />
        <Num
          title={tr('시작 대기 (초)', 'Start delay (s)', '開始待ち (秒)')}
          value={delay}
          min={0}
          max={60}
          step={0.5}
          set={(v) => {
            stop()
            wait(v)
          }}
        />
      </div>
      {guide && row.end - row.start > 120 && (
        <small>
          {tr(
            '2분 이내로 구간을 좁히면 재생할 수 있습니다.',
            'Choose up to two minutes to play.',
            '再生は2分以内の区間を選んでください。',
          )}
        </small>
      )}
      {screen.menu(
        <>
          {move}
          {playButton}
        </>,
      )}
      <div className="tools">
        <button
          className="primary"
          disabled={!current.line && !current.target}
          onClick={() => start(i, !screen.linked)}
        >
          {screen.linked
            ? tr('학생 창에 표시', 'Present in window', '生徒用窓に表示')
            : tr('한 화면으로 수업', 'Teach on this screen', '一画面で進行')}
        </button>
        {screen.linked && (
          <button disabled={!current.line && !current.target} onClick={() => start(i, true)}>
            {tr('한 화면으로 수업', 'Use this screen', '一画面で進行')}
          </button>
        )}
      </div>
      <div className="tools">
        {rows.length > 1 && move}
        {playButton}
      </div>
      <small>
        {tr(
          '공개할 창만 공유하세요. 파일 선택, 수업 종료, 10분 경과 시 화면을 비웁니다.',
          'Share only the student window. It clears on file selection, exit or after ten minutes.',
          '生徒用の窓だけを共有。ファイル選択・終了・10分経過で消去します。',
        )}
      </small>
      {go('N138')}
    </>
  )
}

function GroupTurns(p: ToolProps) {
  const { s, r, player } = p,
    { song, c, guide, go } = context(p)
  const initial = () => defaultPlan(song, s.hasAudio ? r : [0, 8], c.tempo)
  const [plan, set] = useState<TurnPlan>(() =>
    c.turns?.source === song.uid && c.turns?.tempo === c.tempo ? c.turns! : initial(),
  )
  const [consent, opt] = useState(false)
  const screen = useStudentScreen(p, player.stop)
  const { turns, at: i } = plan
  const row = turns[i],
    next = turns[i + 1],
    duration = s.hasAudio ? s.duration : plan.range[1]
  const ready = validPlan(plan, duration)
  const change = (next: TurnPlan, blank = true) => {
    if (blank) screen.blank()
    opt(false)
    c.turns = next
    set(next)
  }
  const edit = (patch: Partial<Turn>) =>
    change({ ...plan, turns: turns.map((t, k) => (k === i ? { ...t, ...patch } : t)) })
  const move = (at: number) => {
    if (at < 0 || at >= turns.length) return
    change({ ...plan, at }, false)
    if (screen.state !== 'off') screen.present(turnSlide(turns[at]), screen.state === 'local')
  }
  const reorder = (step: number) => {
    const list = turns.slice()
    list.splice(i, 1)
    list.splice(i + step, 0, row)
    change({ ...plan, turns: list, at: i + step })
  }
  const { own, shared } = partitionTurns(turns, i)
  const usable = own.filter((x) => x[1] - x[0] >= 0.25)
  const capture = (q: Segment) => {
    if (!consent || !ready || !guide || s.waiting || s.liveOn || s.stage) return
    screen.end()
    c.turns = plan
    opt(false)
    record(
      { ...p, r: plan.range },
      { text: row.role.trim(), tag: 'solo', value: i + 1 },
      { groupPart: row.role.trim(), intent: '따라 부르기' },
      q,
    )
  }
  const step = (
    <>
      <button disabled={!i} onClick={() => move(i - 1)}>
        {tr('이전 차례', 'Previous turn', '前の番')}
      </button>
      <button disabled={!next} onClick={() => move(i + 1)}>
        {tr('다음 차례', 'Next turn', '次の番')}
      </button>
    </>
  )
  const current = turnSlide(row)
  return (
    <>
      <p>
        {tr(
          '녹음 없이 시작합니다. 공개 화면에는 담당 역할과 첫말만 나옵니다.',
          'Starts without recording. Only the role and opening cue will be shown.',
          '録音せずに開始。公開画面には役割と歌い出しだけが出ます。',
        )}
      </p>
      <Choose
        name={tr('부를 순서', 'Singing order', '歌う順序')}
        value={String(i)}
        set={(x) => move(+x)}
        items={turns.map((x, j) => [String(j), String(j + 1) + ' · ' + x.role + '　' + x.line.slice(0, 50)])}
      />
      <div className="tool-callout">
        <strong>
          {current.target}　<span lang="ja">{current.line}</span>
        </strong>
        {next && (
          <small>
            {tr('다음', 'Next', '次')} · {next.role}　{turnSlide(next).line}
          </small>
        )}
      </div>
      <div className="tools">{step}</div>
      <details open={!guide || undefined}>
        <summary>
          {tr('역할과 가사·순서 편집', 'Edit roles, lyrics and order', '役割・歌詞・順番を編集')}
        </summary>
        <Field
          title={tr('공개 역할', 'Public role', '公開する役割')}
          value={row.role}
          set={(v) => edit({ role: v.slice(0, 32) })}
        />
        <Field
          title={tr('담당 가사', 'Turn lyrics', '担当の歌詞')}
          value={row.line}
          set={(line) => edit({ line })}
        />
        <div className="fields">
          <Num
            title={tr('담당 시작 (초)', 'Turn in (s)', '開始 (秒)')}
            min={0}
            max={row.end - 0.05}
            value={row.start}
            step={0.01}
            set={(start) => edit({ start })}
          />
          <Num
            title={tr('담당 끝 (초)', 'Turn out (s)', '終了 (秒)')}
            min={row.start + 0.05}
            max={duration}
            value={row.end}
            step={0.01}
            set={(end) => edit({ end })}
          />
        </div>
        <div className="tools">
          <button disabled={!i} onClick={() => reorder(-1)}>
            ↑ {tr('앞으로', 'Earlier', '前へ')}
          </button>
          <button disabled={!next} onClick={() => reorder(1)}>
            ↓ {tr('뒤로', 'Later', '後へ')}
          </button>
          <button
            disabled={turns.length >= 24}
            onClick={() =>
              change({
                ...plan,
                turns: [
                  ...turns,
                  { line: '', role: String(turns.length + 1), start: plan.range[0], end: plan.range[1] },
                ],
                at: turns.length,
              })
            }
          >
            + {tr('차례 추가', 'Add turn', '順番を追加')}
          </button>
          <button
            disabled={turns.length === 1}
            onClick={() =>
              change({ ...plan, turns: turns.filter((_, j) => i !== j), at: Math.min(i, turns.length - 2) })
            }
          >
            {tr('이 차례 삭제', 'Remove turn', 'この番を削除')}
          </button>
        </div>
        <button onClick={() => change(initial())}>
          {tr('선택 구간에서 순서 다시 만들기', 'Rebuild from selection', '選択区間から作り直す')}
        </button>
        {phraseRows(song, r).length > 24 && (
          <small>
            {tr(
              '앞 24줄입니다. 구간을 좁혀 나머지 줄을 고르세요.',
              'First 24 lines. Narrow the range for more.',
              '先頭24行。範囲を絞って選択できます。',
            )}
          </small>
        )}
      </details>
      {screen.menu(step)}
      <button disabled={!ready} className="primary" onClick={() => screen.present(current)}>
        {screen.linked
          ? tr('학생 창에 차례 표시', 'Show turn in window', '生徒の窓に表示')
          : tr('한 화면에 차례 표시', 'Show turn here', '一画面で表示')}
      </button>
      {!ready && (
        <small>
          {tr('모든 역할과 시간을 확인하세요.', 'Check each role and time.', '全ての役割と時間を確認。')}
        </small>
      )}
      {shared.map((q) => (
        <small key={q[0]}>
          {tr('공동 구간 · 개인 기록 제외', 'Shared · excluded', '共同区間・個人記録から除外')}　{span(q)}
        </small>
      ))}
      {guide && usable.length > 0 && ready && (
        <details>
          <summary>{tr('이번 차례만 개인 녹음', 'Record this turn only', '今回だけ個別に録音')}</summary>
          <small>
            {tr(
              '혼자 부르는 구간만 선택하세요. 같은 기기의 현재 프로필에 역할별로 저장됩니다.',
              'Choose solo passages. Saved by role in the current local profile.',
              '一人の区間を選択。現在のプロフィールに役割別に保存します。',
            )}
          </small>
          <Check
            title={tr(
              '이번 담당자가 녹음을 선택함',
              'Singer wants to record this turn',
              '今回の担当者が録音を選択',
            )}
            value={consent}
            set={opt}
          />
          <div className="tools">
            {usable.map((q) => (
              <button key={q[0]} disabled={!consent} onClick={() => capture(q)}>
                ● {tr('혼자 부르는 구간 녹음', 'Record solo', '一人の区間を録音')} {span(q)}
              </button>
            ))}
          </div>
        </details>
      )}
      {!guide && (
        <div className="tools">
          {go('JP')}
          {go('N105')}
        </div>
      )}
      <button
        onClick={() => {
          screen.end()
          opt(false)
          c.turns = undefined
          c.show('레슨')
        }}
      >
        {tr('그룹 연습 마치기', 'Finish group practice', 'グループ練習を終了')}
      </button>
    </>
  )
}
export default function Classroom(p: ToolProps) {
  return p.id === 'N137' ? <Presentation {...p} /> : <GroupTurns {...p} />
}
