import { Command } from '../Command.tsx'
import { ui, term } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { noteName, seconds, step, type Frame, type Segment } from '../audio/core.ts'
import type { Audition } from './useAudition.ts'
import { framesIn } from './listening.ts'
import { corrected } from './analysis.ts'
import { passages, type evaluate } from './performance.ts'
import { Pick, Num, type Props } from './fields.tsx'
export function Boundaries({
  s,
  voice,
  guide,
  goals,
  range,
  audition,
}: Props & {
  audition: Audition
  voice: Frame[]
  guide: Frame[]
  range: Segment
  goals?: ReturnType<typeof evaluate>['notes']
}) {
  const [layer, change] = useState(guide.length ? '목표 음표' : '내 음표')
  const action = layer === '목표 음표' && guide.length ? '목표 음표' : '내 음표'
  const [edit, set] = useState<Segment>()
  const stop = audition.cancel
  const active = audition.playing === '경계'
  const select = (value?: Segment) => {
    stop()
    set(value)
  }
  const data = action === '목표 음표' ? guide : voice
  const notes = useMemo(
    () => (action === '목표 음표' && goals ? goals.map((n) => n.goal) : passages(data, range)),
    [action, data, range, goals],
  )
  const r = s.current!
  const offset = 12 * Math.log2(440 / (r.conditions?.a4 ?? 440))
  const options = useMemo(
    () =>
      notes.map((n, i) => (
        <option key={i} value={i}>
          {i + 1}　{noteName(n.pitch + offset)}　{seconds(n.start, true)} ~ {seconds(n.end, true)}
        </option>
      )),
    [notes, offset],
  )
  const pos: Segment = edit ?? [notes[0]?.start ?? range[0], Math.min(range[1], notes[0]?.end ?? range[1])]
  const valid = pos[0] >= range[0] && pos[1] <= range[1] + 0.0001 && pos[1] - pos[0] >= 0.075
  const at = notes.findIndex((n) => Math.abs(n.start - pos[0]) < 0.0001)
  const next = at >= 0 ? notes[at + 1] : undefined
  const start = pos[0],
    end = pos[1]
  const preview = useMemo(() => {
    if (!valid) return []
    const slice = framesIn(data, [start, end])
    return passages(
      corrected(slice, [{ action, range: [start, end], value: 0 }], action === '목표 음표', 440),
      [start, end],
    )
  }, [valid, data, start, end, action])
  const play = () => {
    if (active) return stop()
    const track = action === '내 음표' ? s.song.student : s.song.guide
    if (track) audition.play('경계', track, pos)
  }
  return (
    <details>
      <summary>
        {ui('자동 음표 경계 편집 ·')} {notes.length}
        {ui('음')}
      </summary>
      <p>
        {ui(
          '경계를 직접 옮기거나 연속된 음을 묶습니다. 소리가 끊긴 곳과 5프레임 미만의 짧은 조각은 연결하지 않습니다. 원음과 측정 높이는 유지됩니다.',
        )}
      </p>
      <Pick
        title={ui('편집할 음표')}
        value={action}
        set={(v) => {
          change(v)
          select(undefined)
        }}
        items={guide.length ? ['목표 음표', '내 음표'] : ['내 음표']}
      />
      {notes.length > 0 && (
        <label>
          {ui('자동으로 나눈 음')}
          <select
            aria-label={ui('자동으로 나눈 음')}
            value={at >= 0 && Math.abs(Math.min(notes[at].end, range[1]) - end) < 0.0001 ? at : -1}
            onChange={(e) => {
              const x = notes[+e.target.value]
              if (x) select([x.start, Math.min(x.end, range[1])])
            }}
          >
            <option value="-1">{ui('경계 직접 지정')}</option>
            {options}
          </select>
        </label>
      )}
      <div className="fields">
        <Num
          title={ui('음표 시작 (초)')}
          value={pos[0]}
          min={range[0]}
          max={range[1]}
          step={0.001}
          set={(v) => select([v, pos[1]])}
        />
        <Num
          title={ui('음표 끝 (초)')}
          value={pos[1]}
          min={range[0]}
          max={range[1]}
          step={0.001}
          set={(v) => select([pos[0], v])}
        />
      </div>
      <div className="tools">
        {(['시작', '끝'] as const).flatMap((label, i) =>
          [-1, 1].map((direction) => {
            const cut: Segment = [...pos]
            cut[i] += direction * step
            return (
              <button
                key={label + direction}
                disabled={cut[0] < range[0] || cut[1] > range[1] || cut[1] - cut[0] < 0.075}
                onClick={() => select(cut)}
              >
                {term(label)} {direction < 0 ? '−' : '+'}16 ms
              </button>
            )
          }),
        )}
      </div>
      <div className="tools">
        <button disabled={!valid} onClick={play}>
          {active ? ui('음표 듣기 중지') : ui('음표만 듣기')}
        </button>
        {next && (
          <button disabled={next.end <= end} onClick={() => select([start, Math.min(range[1], next.end)])}>
            {ui('다음 음까지 선택')}
          </button>
        )}
        <button
          disabled={!valid || end - start < 0.16}
          onClick={() => select([start, start + Math.round((end - start) / 2 / step) * step])}
        >
          {ui('앞 절반 선택')}
        </button>
        <Command symbol="reset" label={ui('선택 초기화')} disabled={!edit} onClick={() => select()} />
      </div>
      <small role="status">
        {!valid
          ? ui('검토 범위 안에서 0.08초 이상 지정하세요.')
          : !preview.length
            ? ui('다시 나눌 수 있는 유성음이 없습니다.')
            : ui('적용 예상 ·') +
              ' ' +
              preview.length +
              ui('음 ·') +
              ' ' +
              preview.reduce((total, n) => total + n.frames, 0) +
              ui('프레임') +
              (preview.length > 1 ? ' ' + ui('· 끊긴 곳은 분리됩니다.') : '')}
      </small>
      <div className="tools">
        <button
          disabled={!valid || !preview.length}
          onClick={() => {
            stop()
            void s.revise([...(r.edits ?? []), { action, value: 0, range: pos }])
          }}
        >
          {ui('한 음으로 재평가')}
        </button>
      </div>
    </details>
  )
}
