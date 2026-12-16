import { ui, term } from '../i18n/index.ts'
import type { DelayReport } from './calibration.ts'
import type { Props } from './fields.tsx'

const reason = {
  clipped: '입력이 찌그러졌습니다. 스피커나 마이크 음량을 낮추고 다시 측정하세요.',
  missing: '세 신호를 다 듣지 못했습니다. 마이크 선택과 스피커 출력을 확인하세요.',
  unstable: '도착 시각 차이가 8 ms를 넘습니다. 주변 소리를 줄이고 다시 측정하세요.',
  outside: '보정 범위(−200~600 ms)를 벗어났습니다. 입출력 연결을 확인하세요.',
}

export function DelayTrace({ s, report }: Props & { report: DelayReport }) {
  const { attempts, delay, spread } = report
  const times = attempts.flatMap(({ lag, later }) => [lag, later].filter((n): n is number => n != null))
  const start = times.length ? Math.floor(Math.min(...times) / 5) * 5 - 5 : 0
  const end = times.length ? Math.max(start + 20, Math.ceil(Math.max(...times) / 5) * 5 + 5) : 0
  const position = (ms: number) => ({ left: (100 * (ms - start)) / (end - start) + '%' })
  const applied = s.prefs.checked && s.prefs.latency === delay
  return (
    <div className="return-trace">
      <strong>
        {delay == null ? ui('보정 보류') : applied ? ui('보정 적용 중') : ui('추가 보정 제안')}
        {delay != null && <b>{delay} ms</b>}
      </strong>
      {times.length > 0 && (
        <>
          <div className="return-line" aria-hidden="true">
            <small>{ui('회차')}</small>
            <div>
              <small>{start}</small>
              <small>{end} ms</small>
            </div>
            <small>{ui('첫 도착')}</small>
          </div>
          {attempts.map(({ lag, later, clipped }, i) => (
            <div className="return-line" key={i}>
              <span>
                {i + 1}
                {ui('회')}
              </span>
              <div aria-hidden="true">
                {lag != null && <i style={position(lag)} />}
                {later != null && <i className="late" style={position(later)} />}
              </div>
              <span>{lag != null ? lag.toFixed(1) + ' ms' : clipped ? ui('과부하') : ui('미검출')}</span>
            </div>
          ))}
          {spread != null && (
            <small>
              {ui('세 번의 최대 차이')} {spread.toFixed(1)} {ui('ms · 허용 8 ms')}
            </small>
          )}
          {attempts.some((a) => a.later != null) && (
            <small>{ui('점선은 뒤에 온 더 큰 신호입니다. 반사음일 수 있어 제외했습니다.')}</small>
          )}
        </>
      )}
      {report.reason && <p>{term(reason[report.reason])}</p>}
      {delay != null && !applied && (
        <button className="primary" onClick={() => s.set({ latency: delay, checked: true })}>
          {ui('측정값')} {delay} {ui('ms 적용')}
        </button>
      )}
    </div>
  )
}
