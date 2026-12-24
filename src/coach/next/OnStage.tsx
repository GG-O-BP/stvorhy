import { type Props } from '../fields.tsx'
import { tr } from '../tools/catalog.ts'
import { seconds } from '../../audio/core.ts'
import { stateAt, currentSection, type StageAction, type StageRole } from './stage.ts'
import { currentCue } from '../../phrase.ts'
import { ui } from '../../i18n/index.ts'
export function roles(): [StageRole, string][] {
  return [
    ['vocal', tr('보컬', 'Vocal', '歌')],
    ['band', tr('반주', 'Band', '伴奏')],
    ['host', tr('진행', 'Host', '進行')],
  ]
}
export function actionName(kind?: StageAction) {
  return kind === 'chorus'
    ? tr('후렴', 'Chorus', 'サビ')
    : kind === 'bridge'
      ? tr('브리지', 'Bridge', '間奏')
      : kind === 'wait'
        ? tr('다음 곡 대기', 'Hold next song', '次の曲で待機')
        : tr('도입', 'Intro', '導入')
}
export function StageReadout({ s }: Props) {
  const c = s.coach,
    r = c.recital!,
    { plan, role, index, pending } = r
  const range = s.loop!,
    next = c.book.sets[index + 1]
  const { bar, line, future, section, next: edge } = stateAt(r, s.time)
  const cues = s.song.lyrics?.cues ?? []
  const i = currentCue(cues, s.time),
    active = cues[i]?.t >= range[0] - 0.001 ? cues[i] : undefined
  const later = cues
    .slice(i + 1, i + 7)
    .filter((x) => x.t >= range[0] && x.t < range[1])
    .map((x) => x.original || x.text)
    .join(' ')
  const nextPart =
    pending?.action ?? (edge != null && edge < range[1] ? currentSection(plan, edge) : undefined)
  return (
    <>
      <div className="tools stage-roles">
        {roles().map(([v, name]) => (
          <button
            key={v}
            aria-pressed={v === role}
            onClick={() => {
              r.role = v
              s.emit()
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="stage-columns">
        <div>
          {role === 'host' ? (
            <>
              <p>{tr('남은 시간', 'Remaining', '残り')}</p>
              <strong>{seconds(range[1] - s.time)}</strong>
              <p>→ {next?.name || tr('마지막 곡', 'Last song', '最後の曲')}</p>
            </>
          ) : role === 'band' ? (
            <>
              <p>
                {tr('반주 키', 'Backing key', '伴奏キー')} {c.backingKey > 0 ? '+' : ''}
                {c.backingKey} st · ♩ {plan.bpm}　{line?.note}
              </p>
              <strong>{line?.chords.join(' ') || '—'}</strong>
              <p>→ {future?.chords.join(' ') || '—'}</p>
            </>
          ) : (
            <>
              <p>
                {r.cue}　{plan.partner}
              </p>
              <strong>{active?.original || active?.text || line?.words || ui('간주')}</strong>
              <p>{active?.direction || later || future?.words}</p>
            </>
          )}
        </div>
        {role !== 'host' && (
          <div className="stage-order">
            <span>
              #{bar} {actionName(section)}
            </span>
            <span>
              → {(edge != null && edge < range[1]) || pending ? actionName(nextPart) : (next?.name ?? '■')}
            </span>
          </div>
        )}
      </div>
      <div className="stage-alert">
        {s.countIn > 0 && <b>♩ {s.countIn}　</b>}
        {pending ? (
          <strong>
            {actionName(pending.action)} · {Math.max(0, pending.at - s.time).toFixed(1)} s
          </strong>
        ) : (
          <span>
            {r.dropped
              ? tr('출력 변경 · 개인 큐 꺼짐', 'Output changed · cues off', '出力変更・キュー停止')
              : c.privateCues.active
                ? tr('개인 큐 사용 중', 'Private cue on', '個人キュー有効')
                : r.safe
                  ? tr('반주만', 'Backing only', '伴奏のみ')
                  : ''}
          </span>
        )}
      </div>
    </>
  )
}
export function StageQueue({ s }: Props) {
  const c = s.coach,
    r = c.recital!
  if (!s.mode) return null
  return (
    <div className="tools stage-queue">
      {r.pending ? (
        <button className="stage-undo" onClick={() => s.queueStage()}>
          {tr('예약 취소', 'Cancel jump', '予約取消')} · ⌫
        </button>
      ) : (
        <>
          <button onClick={() => s.queueStage('chorus')}>
            {tr('후렴 반복', 'Repeat chorus', 'サビを反復')} · C
          </button>
          <button onClick={() => s.queueStage('bridge')}>{actionName('bridge')} · B</button>
          {c.book.sets[r.index + 1] && (
            <button onClick={() => s.queueStage('wait')}>{actionName('wait')} · N</button>
          )}
        </>
      )}
    </div>
  )
}
