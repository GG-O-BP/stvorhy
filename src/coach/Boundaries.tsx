import { useMemo, useState } from 'react'
import { noteName, seconds, type Frame, type Segment } from '../audio/core.ts'
import { passages } from './performance.ts'
import { Pick, Num, type Props } from './fields.tsx'
export function Boundaries({
  s,
  voice,
  guide,
  range,
}: Props & { voice: Frame[]; guide: Frame[]; range: Segment }) {
  const [layer, change] = useState(guide.length ? '목표 음표' : '내 음표')
  const action = layer === '목표 음표' && guide.length ? '목표 음표' : '내 음표'
  const [edit, select] = useState<Segment>()
  const notes = useMemo(
    () => passages(action === '목표 음표' ? guide : voice, range),
    [action, guide, voice, range],
  )
  const r = s.current!
  const pos = edit ?? [notes[0]?.start ?? range[0], Math.min(range[1], notes[0]?.end ?? range[1])]
  const valid = pos[0] >= range[0] && pos[1] <= range[1] + 0.0001 && pos[1] - pos[0] >= 0.075
  return (
    <details>
      <summary>자동 음표 경계 편집 · {notes.length}음</summary>
      <p>
        경계를 직접 옮기거나 연속된 음을 묶습니다. 소리가 끊긴 곳과 5프레임 미만의 짧은 조각은 연결하지
        않습니다. 원음과 측정 높이는 유지됩니다.
      </p>
      <Pick
        title="편집할 음표"
        value={action}
        set={(v) => {
          change(v)
          select(undefined)
        }}
        items={guide.length ? ['목표 음표', '내 음표'] : ['내 음표']}
      />
      {notes.length > 0 && (
        <label>
          자동으로 나눈 음
          <select
            value={notes.findIndex((x) => x.start === pos[0])}
            onChange={(e) => {
              const x = notes[+e.target.value]
              if (x) select([x.start, Math.min(x.end, range[1])])
            }}
          >
            <option value="-1">경계 직접 지정</option>
            {notes.map((n, i) => (
              <option key={i} value={i}>
                {i + 1}　{noteName(n.pitch + 12 * Math.log2(440 / (r.conditions?.a4 ?? 440)))}　
                {seconds(n.start, true)} ~ {seconds(n.end, true)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="fields">
        <Num
          title="음표 시작 (초)"
          value={pos[0]}
          min={range[0]}
          max={range[1]}
          step={0.001}
          set={(v) => select([v, pos[1]])}
        />
        <Num
          title="음표 끝 (초)"
          value={pos[1]}
          min={range[0]}
          max={range[1]}
          step={0.001}
          set={(v) => select([pos[0], v])}
        />
      </div>
      <div className="tools">
        <button
          disabled={!valid}
          onClick={() => {
            s.setLoop(pos, true)
            s.auditionTrack(action === '내 음표' ? 'student' : 'model')
          }}
        >
          음표만 듣기
        </button>
        <button
          disabled={!valid}
          onClick={() => void s.revise([...(r.edits ?? []), { action, value: 0, range: pos }])}
        >
          한 음으로 재평가
        </button>
      </div>
    </details>
  )
}
