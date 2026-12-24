import { type Assessment } from '../criteria.ts'
import { tr } from './catalog.ts'

// A matched-note success rate must never imply that the entire passage was observed.
export function NoteCount({ score }: { score?: Assessment }) {
  if (!score?.required || score.verified == null) return null
  return (
    <div className="verified-count">
      <span>
        {tr('목표', 'Target', '目標')} {score.required}
      </span>
      <span>
        {tr('확인', 'Verified', '確認')} {score.verified}
      </span>
      {score.passed != null && (
        <span>
          {tr('기준 충족', 'Passed', '達成')} {score.passed}/{score.assessed}
        </span>
      )}
      {score.required > score.verified && (
        <strong>
          {tr('미확인', 'Unverified', '未確認')} {score.required - score.verified}
        </strong>
      )}
      {!!score.excluded && (
        <small>
          {tr('직접 제외한 구간', 'Excluded ranges', '除外範囲')} {score.excluded}
        </small>
      )}
    </div>
  )
}
