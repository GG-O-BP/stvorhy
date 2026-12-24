import { title } from './tools/catalog.ts'
import { ui, term } from '../i18n/index.ts'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { midi, seconds, clamp, SR, type Frame } from '../audio/core.ts'
import { Box, Check, Num, Pick, type Props } from './fields.tsx'
import { keyLabel } from './keys.ts'
import {
  entryPoints,
  waitingFor,
  modes,
  positionAt,
  rateAt,
  excerpt,
  type Policy,
  type FollowMap,
} from './followMap.ts'
import './follow.css'

function note(s: Props['s'], hz: number) {
  return keyLabel(midi(hz, s.prefs.a4), s.coach.naming)
}

// Draw an overview at most one pitch per horizontal unit. Clear gaps
// between lines make rests visible without a separate strip of markers.
function overview(frames: Frame[], a: number, b: number) {
  const pitches: [number, number][] = []
  let low = 128,
    high = 0
  for (const f of frames) {
    if (f.t < a || f.t >= b || !f.hz || f.harmonic || (f.confidence ?? f.clarity) < 0.5) continue
    const x = Math.round((900 * (f.t - a)) / (b - a))
    if (pitches.at(-1)?.[0] === x) continue
    const n = midi(f.hz)
    low = Math.min(n, low)
    high = Math.max(n, high)
    pitches.push([x, n])
  }
  return pitches
    .map(([x, n], i) => {
      const y = 37 - Math.round((n - (low + high) / 2) * Math.min(8, 46 / (high - low || 1)))
      const previous = pitches[i - 1]
      return (
        (previous && x - previous[0] <= Math.max(2, 24 / (b - a)) && Math.abs(n - previous[1]) < 0.8
          ? 'L'
          : 'M') +
        x +
        ' ' +
        y +
        'h1'
      )
    })
    .join('')
}

export function FollowSetup({ s }: Props) {
  const c = s.coach,
    [a, b] = c.range,
    song = s.song
  const [policy, choose] = useState<Policy>(waitingFor[0])
  const [silent, mute] = useState(false)
  const [limit, setLimit] = useState(4)
  const [omitted, skip] = useState<number[]>([])
  const [cursor, inspect] = useState(0)
  const duration = b - a
  const path = useMemo(
    () => (song.guide && duration >= 1 && duration <= 180 ? overview(song.guide.frames, a, b) : ''),
    [song.guide, a, b, duration],
  )
  const entries = useMemo(
    () =>
      entryPoints(
        song,
        [a, b],
        c.book.holds.filter((x) => x.source === song.uid).map((x) => x.t / c.tempo),
        policy,
      ),
    [song, a, b, c.book.holds, c.tempo, policy],
  )
  const points = entries.filter((p) => !omitted.includes(p.at))
  const focus = entries[Math.min(cursor, entries.length - 1)]
  const waiting = policy !== waitingFor[0]
  const issue =
    duration < 1 || duration > 180
      ? '연습 구간을 1초에서 3분 사이로 맞추세요.'
      : !path
        ? '음높이가 있는 가이드를 열어 주세요.'
        : waiting && !entries.length
          ? policy === '지정한 신호'
            ? '‘늘임표와 대기 신호’에서 다음 음 앞에 신호를 추가하고 그 음이 포함된 구간을 선택하세요.'
            : '이 구간에서 뚜렷한 진입음을 찾지 못했습니다.'
          : waiting && !points.length
            ? '기다릴 음을 하나 이상 포함하거나 대기 없이 진행하세요.'
            : ''
  return (
    <Box title={ui('가창 추종 반주')} detail={ui('이어폰으로 부르면 음의 변화에 맞춰 72~128%로 진행합니다.')}>
      <button onClick={() => c.browse('N100')}>{title('N100')} →</button>
      <div className={waiting ? 'entry-fields' : ''}>
        <Pick
          title={ui('진입 대기')}
          value={policy}
          items={[...waitingFor]}
          set={(v) => {
            choose(v as Policy)
            skip([])
            inspect(0)
          }}
        />
        {waiting && <Num title={ui('대기 한도 (초)')} min={1} max={8} value={limit} set={setLimit} />}
      </div>
      {path && (
        <div className="follow-strip">
          <div className="follow-stamps">
            <span>{seconds(a, true)}</span>
            <b>{waiting ? ui('대기') + ' ' + points.length + ui('곳') : (b - a).toFixed(1) + ui('초')}</b>
            <span>{seconds(b, true)}</span>
          </div>
          <svg
            viewBox="0 0 900 72"
            preserveAspectRatio="none"
            role="img"
            aria-label={ui('선택 구간의 가이드 음높이와 대기 위치')}
          >
            <path d="M0 37H900" stroke="#c5d1cc" />
            <path d={path} fill="none" stroke="#155341" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
            {entries.map((p) => {
              const x = (900 * (p.at - a)) / duration
              return (
                <path
                  key={p.at}
                  d={'M' + x + ' 0V72'}
                  stroke={omitted.includes(p.at) ? '#777' : '#a24917'}
                  strokeDasharray={omitted.includes(p.at) ? '3 4' : undefined}
                  strokeWidth={p === focus ? 3 : 1.2}
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}
          </svg>
          {focus && (
            <div className="entry-edit">
              <select
                aria-label={ui('대기할 음 확인')}
                value={entries.indexOf(focus)}
                onChange={(e) => inspect(Number(e.target.value))}
              >
                {entries.map((p, i) => (
                  <option key={p.at} value={i}>
                    {i + 1}　{seconds(p.at, true)}　{note(s, p.hz)}{' '}
                    {omitted.includes(p.at) ? ui('· 제외') : ''}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  skip(
                    omitted.includes(focus.at)
                      ? omitted.filter((t) => t !== focus.at)
                      : [...omitted, focus.at],
                  )
                }
              >
                {omitted.includes(focus.at) ? ui('다시 포함') : ui('이 음 제외')}
              </button>
            </div>
          )}
        </div>
      )}
      <Check title={ui('소리 없이 위치만 추종')} value={silent} set={mute} />
      {issue ? (
        <p role="status">{term(issue)}</p>
      ) : (
        <small>
          {waiting
            ? ui('표시한 음을 부르면 이어집니다. 옥타브를 바꿔도 됩니다. 한 곳당') +
              ' ' +
              limit +
              ui('초, 합계 60초까지 기다립니다.')
            : ui('쉬는 동안에도 진행합니다. 입력이 약해지면 기준 속도로 돌아갑니다.')}
        </small>
      )}
      <button className="primary" disabled={!!issue} onClick={() => c.follow({ points, limit, silent })}>
        {ui('이 구간 추종 녹음')}
      </button>
    </Box>
  )
}

const outcome = {
  voice: '목소리로 이어감',
  hand: '직접 이어감',
  limit: '대기 한도 도달',
  stop: '대기 중 녹음 종료',
}

function speedTrace(m: FollowMap, duration: number) {
  const hop = m.hop / SR / (m.speed ?? 1)
  let trace = '',
    draw = false,
    furthest = 0,
    focus = 0
  for (let i = 1; i < m.positions.length; i++) {
    const rate = ((m.positions[i] - m.positions[i - 1]) * SR) / m.hop
    if (m.states?.[i] === 3 || !rate || rate < 0.72 - 1e-6 || rate > 1.28 + 1e-6) {
      draw = false
      continue
    }
    const y = (44 - 120 * (rate - 1)).toFixed(1)
    trace +=
      (draw ? 'L' : 'M') +
      Math.round(((i - 1) * hop * 900) / duration) +
      ' ' +
      y +
      'H' +
      Math.round((i * hop * 900) / duration)
    draw = true
    if (Math.abs(rate - 1) > furthest) {
      furthest = Math.abs(rate - 1)
      focus = (i - 0.5) * hop
    }
  }
  return { trace, focus: clamp(focus, 0, duration) }
}

export function FollowReview({ s, map }: Props & { map: FollowMap }) {
  const speed = map.speed ?? 1,
    d = s.duration,
    waits = map.waits ?? []
  const { trace, focus } = useMemo(() => speedTrace(map, d), [map, d])
  const [selection, select] = useState(waits.length ? (waits[0].from + waits[0].to) / 2 / speed : focus)
  const [alone, solo] = useState(false)
  const position = useSyncExternalStore(s.subscribe, () => (s.mode === 'play' ? s.time : null))
  const t = clamp(position ?? selection, 0, d)
  const current = waits.findIndex((w) => w.from <= t * speed && t * speed < w.to)
  const pause = waits[current]
  const state = map.states?.[Math.floor((t * speed * SR) / map.hop)]
  const rate = rateAt(map, t)
  const label = pause
    ? '진입 대기'
    : rate < 0.72 - 1e-6
      ? '진입 직전'
      : term(modes[state ?? -1] ?? '진행') + ' · ' + Math.round(100 * rate) + '%'
  const play = () => {
    if (s.mode) {
      s.stop()
      return
    }
    const mix = s.conditions ?? s.mix
    const clip = excerpt(
      s.song,
      pause ? pause.to / speed : t,
      alone || !!map.silent ? 0 : mix.guide,
      alone || !!map.silent ? 0 : mix.backing,
      s.offset,
    )
    s.playFiltered(clip.samples, clip.range)
  }
  return (
    <Box title={ui('추종 기록')}>
      <div className="follow-strip">
        <div className="follow-stamps">
          <b>{term(label)}</b>
          <span>
            {map.silent ? ui('무반주 ·') + ' ' : ''}
            {ui('대기')} {waits.length}
            {ui('회')}
          </span>
        </div>
        <div className="speed-plot">
          <svg viewBox="0 0 900 88" preserveAspectRatio="none" aria-hidden="true">
            <path stroke="#c4d4cc" d="M0 10H900M0 78H900" strokeDasharray="3 5" />
            <path stroke="#7f9688" d="M0 44H900" />
            {waits.map((p, i) => (
              <rect
                fill={i === current ? '#e8b483' : '#f1d8b9'}
                key={i}
                x={(p.from / speed / d) * 900}
                width={Math.max(1, ((p.to - p.from) / speed / d) * 900)}
                height={88}
              />
            ))}
            <path d={trace} stroke="#115541" strokeWidth={2} fill="none" vectorEffect="non-scaling-stroke" />
            <path
              d={'M' + (t / d) * 900 + ' 0v88'}
              stroke="#90370b"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <input
            type="range"
            aria-label={ui('추종 위치')}
            aria-valuetext={seconds(t, true) + ' ' + term(label)}
            min={0}
            max={d}
            step={0.01}
            value={t}
            onChange={(e) => {
              if (s.mode) s.stop()
              select(Number(e.currentTarget.value))
            }}
          />
        </div>
        <div className="follow-stamps">
          <span>
            {ui('녹음')} {seconds(t, true)}
          </span>
          <span>
            {ui('원곡')} {seconds(positionAt(map, t), true)}
          </span>
        </div>
      </div>
      {waits.length > 0 && (
        <select
          aria-label={ui('대기 위치로 이동')}
          value={current}
          onChange={(e) => {
            const w = waits[Number(e.target.value)]
            if (w) {
              if (s.mode) s.stop()
              select((w.from + w.to) / 2 / speed)
            }
          }}
        >
          <option value={-1} disabled>
            {ui('대기 위치로 이동')}
          </option>
          {waits.map((w, i) => (
            <option key={i} value={i}>
              {i + 1}　{w.label ? w.label + ' · ' : ''}
              {note(s, w.hz)} · {((w.to - w.from) / speed).toFixed(2)}
              {ui('초 ·')} {term(outcome[w.exit])}
            </option>
          ))}
        </select>
      )}
      <small>
        {ui('가운데 선은 기준 속도입니다.')}{' '}
        {waits.length ? ui('주황색은 진입을 기다린 시간입니다.') + ' ' : ''}
        {ui('선을 짚어 전후를 들어 보세요.')}
      </small>
      <div className="tools">
        <button className="primary" onClick={play} disabled={s.waiting}>
          {s.mode ? ui('대목 듣기 중지') : ui('이 대목 듣기')}
        </button>
        {!map.silent && s.song.student && (
          <Check
            title={ui('내 소리만')}
            value={alone}
            set={(v) => {
              if (s.mode) s.stop()
              solo(v)
            }}
          />
        )}
      </div>
    </Box>
  )
}
