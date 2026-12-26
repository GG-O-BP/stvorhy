import { ui, term } from '../i18n/index.ts'
import { useState, useMemo } from 'react'
import { beatMap, meterDefault, pulseSong, type Pulse } from './meter.ts'
import { Box, Field, Num, Pick, type Props } from './fields.tsx'
import { single } from './session.ts'
export function Meter({ s }: Props) {
  const [p, set] = useState<Pulse>(() => s.song.pulse ?? { ...meterDefault, bpm: s.prefs.bpm })
  const edit = (x: Partial<Pulse>) => set({ ...p, ...x })
  const [taps, tap] = useState<number[]>([])
  function measure() {
    const now = performance.now(),
      next = now - (taps.at(-1) ?? 0) > 2100 ? [now] : [...taps.slice(-7), now]
    tap(next)
    if (next.length >= 3) {
      const diffs = next
        .slice(1)
        .map((x, i) => x - next[i])
        .sort((a, b) => a - b)
      edit({ bpm: Math.max(40, Math.min(220, Math.round(60000 / diffs[Math.floor(diffs.length / 2)]))) })
    }
  }
  const run = (sing: boolean) => {
    try {
      s.coach.practice(pulseSong(p), p.bpm)
      s.mix.backing = 0.8
      if (sing) s.coach.start({ ...single, intent: '리듬만' })
      else s.play()
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <Box
      title={ui('변박과 세분박')}
      detail={ui(
        '공백으로 마디를 바꾸고 +로 강세를 묶습니다. 2+3 3+2는 5박 두 마디에서 강조 위치가 달라집니다.',
      )}
    >
      <div className="tools">
        {['4', '3', '3+3', '2+2+3', '4 3 2+3 3+2+2'].map((x) => (
          <button key={x} onClick={() => edit({ group: x })}>
            {term(x)}
          </button>
        ))}
      </div>
      <Field title={ui('박 묶음')} value={p.group} set={(group) => edit({ group })} />
      <div className="fields">
        <Pick
          title={ui('박자표 분모')}
          items={['2', '4', '8', '16']}
          value={String(p.unit)}
          set={(x) => edit({ unit: +x })}
        />
        <Pick
          title={ui('한 박을 나눌 수')}
          items={['1', '2', '3', '4', '6']}
          value={String(p.divide)}
          set={(x) => edit({ divide: +x })}
        />
        <Num title={ui('4분음표 BPM')} min={40} max={220} value={p.bpm} set={(bpm) => edit({ bpm })} />
        <Num
          title={ui('마디마다 BPM 변화')}
          min={-24}
          max={24}
          value={p.change}
          set={(change) => edit({ change })}
        />
        <Num title={ui('전체 마디 수')} min={1} max={128} value={p.bars} set={(bars) => edit({ bars })} />
        <Num
          title={ui('몇 마디 뒤 한 마디 무음')}
          min={0}
          max={16}
          value={p.quiet}
          set={(quiet) => edit({ quiet })}
        />
      </div>
      <div className="tools">
        <button onClick={measure}>
          {ui('탭 템포')}
          {'　'}
          {p.bpm}
        </button>
        <button onClick={() => run(false)}>{ui('박자만 듣기')}</button>
        <button onClick={() => run(true)}>{ui('변박에 맞춰 녹음')}</button>
      </div>
    </Box>
  )
}
export function PulseBar({ s }: Props) {
  const p = s.song.pulse!
  const events = useMemo(() => beatMap(p).events, [p])
  const [taps, save] = useState<number[]>([])
  const t = s.time * s.coach.tempo
  let lo = 0,
    hi = events.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (events[mid].time <= t) lo = mid
    else hi = mid
  }
  const e = events[lo],
    first = lo - e.beat * p.divide - e.sub
  const bars = useMemo(
    () => events.flatMap((x, index) => (!x.sub && !x.beat ? [{ ...x, index }] : [])),
    [events],
  )
  const group = p.group.trim().split(/\s+/)
  // Keep the tap target in place as the window reaches either end.
  const startBar = Math.max(0, Math.min(e.bar - 1, bars.length - 5))
  return (
    <div className="bar-count" data-bar={e.bar}>
      <span>
        {e.bar + 1} / {p.bars} {ui('마디　·')}
        {'　'}
        {e.count}/{p.unit}　·　{Math.round(e.speed * s.coach.tempo)} BPM
      </span>
      <strong>
        {s.countIn ? ui('준비') + ' ' + s.countIn : e.beat + 1}
        <small>
          　{e.sub + 1} / {p.divide}
        </small>
      </strong>
      <div>
        {Array.from({ length: e.count }, (_, i) => (
          <span key={i} data-current={i === e.beat} data-accent={events[first + i * p.divide].strong}>
            {i + 1}
          </span>
        ))}
      </div>
      <section className="beat-track" aria-label={ui('마디별 박 묶음')}>
        {bars.slice(startBar, startBar + 5).map((v) => (
          <button
            key={v.bar}
            disabled={s.liveOn}
            aria-current={v.bar === e.bar}
            onClick={() => s.seek(v.time / s.coach.tempo)}
          >
            <small>{v.bar + 1}</small>
            <span>{group[v.bar % group.length]}</span>
            <i>
              {Array.from({ length: v.count }, (_, n) => (
                <b
                  key={n}
                  data-strong={events[v.index + n * p.divide].strong}
                  data-active={e.bar === v.bar && e.beat === n}
                />
              ))}
            </i>
            <small>{p.quiet && v.bar % (p.quiet + 1) === p.quiet ? ui('쉼') : v.speed + ' BPM'}</small>
          </button>
        ))}
      </section>
      {!s.liveOn && !s.current && (
        <section className="beat-taps">
          <button
            disabled={!s.mode || !!s.countIn}
            onPointerDown={(e) => {
              if (e.button === 0) e.currentTarget.click()
            }}
            onClick={(e) => {
              if (e.detail || !s.mode || !s.ctx) return
              const time = (s.start + s.ctx.currentTime - s.anchor - s.outputDelay) * s.coach.tempo
              const beat = events.reduce((a, b) =>
                b.sub || Math.abs(time - a.time) < Math.abs(time - b.time) ? a : b,
              )
              save([...taps.slice(-9), Math.round(((time - beat.time) * 1000) / s.coach.tempo)])
            }}
          >
            {ui('박에 맞춰 탭')}
          </button>
          <p>
            {taps.length
              ? taps.map((n, i) => (
                  <span key={i}>
                    {n > 0 ? '+' : ''}
                    {n}{' '}
                  </span>
                ))
              : ui('현재 박을 듣고 아래로 눌러 보세요.')}
          </p>
          <small>{ui('가까운 박과의 차이 (ms)　− 빠름 / + 늦음　·　입력 지연 포함')}</small>
        </section>
      )}
    </div>
  )
}
