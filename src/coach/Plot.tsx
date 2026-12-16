import { ui } from '../i18n/index.ts'
import { midi, clamp, step, type Frame, type Segment } from '../audio/core.ts'
import { voiced, within, percentile } from './analysis.ts'
import { stamp } from './SongPractice.tsx'
export function Plot({
  data,
  range,
  level = false,
  cadence = step,
}: {
  data: [string, Frame[]][]
  range: Segment
  level?: boolean
  cadence?: number
}) {
  const rows = data.map(([name, frames]) => ({
    name,
    frames: frames.filter((f) => within(f, range) && voiced(f)),
  }))
  const read = (f: Frame) => (level ? f.level : midi(f.hz))
  const values = rows.flatMap((r) => r.frames.map(read)),
    lo = percentile(values, 0.01) - 1,
    hi = percentile(values, 0.99) + 1
  return (
    <div className="lanes">
      {rows.map(({ name, frames }) => {
        const d = frames
          .map((f, i) => {
            const x = ((f.t - range[0]) * 480) / (range[1] - range[0])
            const y = clamp(52 - ((read(f) - lo) * 48) / (hi - lo), 2, 54)
            return (
              (i && f.t - frames[i - 1].t < cadence * 1.8 ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)
            )
          })
          .join(' ')
        return (
          <div key={name}>
            <b>{name}</b>
            {frames.length ? (
              <svg
                viewBox="0 0 480 56"
                preserveAspectRatio="none"
                aria-label={name + (level ? ' ' + ui('음량') : ' ' + ui('음높이'))}
              >
                <path
                  d={d}
                  stroke="currentColor"
                  strokeWidth={2.5}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            ) : (
              <small>{ui('유효한 구간 없음')}</small>
            )}
          </div>
        )
      })}
      <small>
        {stamp(range)} {ui('· 같은 축 ·')} {level ? ui('상대 음량 (dBFS)') : ui('음높이')}{' '}
        {ui('· 공백은 미검출 또는 제외')}
      </small>
    </div>
  )
}
