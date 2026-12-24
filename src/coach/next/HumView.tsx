import { useEffect, useRef } from 'react'
import { noteName, clamp } from '../../audio/core.ts'
import { tr } from '../tools/catalog.ts'
import type { Props } from '../fields.tsx'
function StillKeys({ band, pitch }: { band: [number, number]; pitch: number }) {
  const black = (n: number) => [1, 3, 6, 8, 10].includes(n % 12)
  const margin = Math.max(1, Math.ceil((10 - band[1] + band[0]) / 2))
  let lo = band[0] - margin,
    hi = band[1] + margin
  if (black(lo)) lo--
  if (black(hi)) hi++
  const notes = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const whites = notes.filter((n) => !black(n))
  const unit = 350 / whites.length
  return (
    <svg className="hum-keys" viewBox="0 0 350 92" aria-hidden="true">
      {[...whites, ...notes.filter(black)].map((n) => {
        const raised = black(n)
        const index = whites.indexOf(raised ? n + 1 : n)
        const x = unit * (index - (raised ? 0.32 : 0))
        const width = unit * (raised ? 0.64 : 1)
        const active = n === pitch
        return (
          <g key={n} data-note={n} data-active={active} opacity={n < band[0] || n > band[1] ? 0.48 : 1}>
            <rect
              x={x + 0.6}
              y={1}
              width={width - 1.2}
              height={raised ? 54 : 89}
              rx={2}
              fill={active ? '#6be4bb' : raised ? '#092228' : '#e3eeeb'}
              stroke={active ? '#072621' : 'none'}
            />
            {active && (
              <circle cx={x + width / 2} cy={raised ? 35 : 66} r={Math.min(5, width / 3)} fill="#0d473a" />
            )}
            {!raised && unit > 24 && (
              <text x={x + unit / 2} y={84} textAnchor="middle" fontSize={11} fill="#223a36">
                {noteName(n)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
export function HumView({ s }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!s.waiting) button.current?.focus()
  }, [s.waiting])
  const game = s.coach.humming!
  const { round: x, reduced } = game
  const pitch = x.targets[Math.min(x.targets.length - 1, x.index)]
  const cents = x.cents
  const hint = cents == null ? '—' : Math.abs(cents) <= 50 ? '✓' : cents < 0 ? '↑' : '↓'
  return (
    <section
      className="hum-screen"
      role="dialog"
      aria-modal="true"
      aria-label={tr('허밍 연습', 'Humming', 'ハミング')}
    >
      <small>
        {tr(
          '실시간 추정 · 소리는 저장하지 않음',
          'Live estimate · no sound saved',
          'リアルタイム推定・音声保存なし',
        )}{' '}
        · {Math.min(x.index + 1, x.targets.length)} / {x.targets.length}
      </small>
      <h2 aria-live="polite">{noteName(pitch)}</h2>
      {reduced ? (
        <StillKeys band={x.band} pitch={pitch} />
      ) : (
        <div className="hum-keys" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} data-active={i === 3}>
              {noteName(pitch + i - 3)}
            </span>
          ))}
          {cents != null && <i style={{ left: 50 + clamp(cents / 7, -48, 48) + '%' }} />}
        </div>
      )}
      <strong>
        {s.waiting
          ? tr('입력 준비 중', 'Connecting…', '準備中')
          : x.paused
            ? tr('쉬는 중 · 허밍으로 계속', 'Rest · hum to resume', '休憩中・ハミングで続ける')
            : hint + ' ' + (cents != null ? cents + ' ct' : '')}
      </strong>
      <small>
        {tr('유지', 'Held', '維持')} {x.total.toFixed(1)} s　{tr('쉼', 'Pauses', '休み')} {x.rests}
      </small>
      <button ref={button} disabled={s.waiting} onClick={() => s.stop()}>
        ■ {tr('여기까지', 'Finish', 'ここまで')}
      </button>
    </section>
  )
}
