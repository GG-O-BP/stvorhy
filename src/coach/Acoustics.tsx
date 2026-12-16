import { ui, format, term } from '../i18n/index.ts'
import type { Audition } from './useAudition.ts'
import { useMemo, useState } from 'react'
import { seconds, type Frame, type Segment } from '../audio/core.ts'
import { Box, Num, Pick, type Props } from './fields.tsx'
import {
  source,
  type Source,
  spectrum,
  synth,
  speechStats,
  startingSpeech,
  gestures,
  leakage,
} from './acoustics.ts'
import { single } from './session.ts'
const params: [keyof Source, string, number, number, number][] = [
  ['pitch', '기본 주파수 (Hz)', 75, 720, 1],
  ['f1', 'F1 (Hz)', 180, 1050, 10],
  ['f2', 'F2 (Hz)', 650, 3200, 10],
  ['tilt', '고음 감쇠 (dB/옥타브)', 3, 18, 1],
  ['vibrato', '진동 속도 (Hz)', 3, 9, 0.1],
  ['width', '진동 편폭 (ct)', 0, 120, 1],
]
export function Synthesis({ s }: Props) {
  const [base, set] = useState(source),
    [idx, edit] = useState(1),
    [value, change] = useState(350)
  const [key, label, low, high, step] = params[idx]
  const other = { ...base, [key]: value }
  const [quiz, ask] = useState<{ x: 0 | 1; answer?: 0 | 1 }>()
  const distinct = value !== base[key] && (key !== 'vibrato' || base.width !== 0)
  function begin() {
    const x = Math.random() < 0.5 ? 0 : 1
    ask({ x })
    void play([base, other, x === 0 ? base : other]).catch((e) => {
      ask(undefined)
      s.error(e)
    })
  }
  async function play(samples: Source[]) {
    s.stop()
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    await ctx.resume()
    if (s.mode || s.modal !== 'coach') return
    const c = s.coach
    c.stopTone?.()
    const nodes = samples.map((p) => {
      const x = synth(p)
      const n = ctx.createBufferSource()
      n.buffer = ctx.createBuffer(1, x.length, 44100)
      n.buffer.getChannelData(0).set(x)
      n.connect(ctx.destination)
      n.onended = () => n.disconnect()
      return n
    })
    const t = ctx.currentTime + 0.025
    nodes.forEach((v, i) => v.start(t + i * 2.25))
    c.stopTone = () => nodes.forEach((n) => n.stop())
  }
  const graph = [spectrum(base), spectrum(other)]
  const ref = Math.max(...graph.flat())
  return (
    <Box
      title={ui('합성 음색 실험')}
      detail={ui(
        '한 변수만 달리한 합성 소리입니다. 봉우리는 계산한 배음 크기이며 실제 가수의 측정값과 구분합니다.',
      )}
    >
      <svg viewBox="0 0 358 126" className="harmonics" aria-label={ui('A와 B의 배음 크기 비교')}>
        {graph.map((row, i) => (
          <g key={i} fill={i ? '#b3f782' : '#b5c7fe'}>
            <text x="6" y={24 + i * 53}>
              {i ? 'B' : 'A'}
            </text>
            {row.map((v, k) => {
              const x = 25 + (325 * (k + 1) * (i ? other : base).pitch) / 5000,
                h = Math.max(0, 46 + 18 * Math.log10(v / ref))
              return x <= 350 ? <rect key={k} x={x} y={50 + i * 53 - h} width={2} height={h} /> : null
            })}
          </g>
        ))}
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <text key={n} x={25 + n * 65} y={121} textAnchor="middle" fontSize="10" fill="#c4cecc">
            {n}k
          </text>
        ))}
      </svg>
      <Pick
        title={ui('비교할 한 요소')}
        items={params.map((x) => x[1])}
        value={label}
        set={(v) => {
          const i = params.findIndex((x) => x[1] === v)
          ask(undefined)
          edit(i)
          change(base[params[i][0]])
        }}
      />
      <label>
        B　{term(label)}　{base[key]} → {value}
        <input
          type="range"
          aria-label={ui('비교값 B')}
          min={low}
          max={high}
          step={step}
          value={value}
          onChange={(e) => {
            ask(undefined)
            change(+e.target.value)
          }}
        />
      </label>
      <div className="tools">
        {[
          ['A', [base]],
          ['B', [other]],
          ['A 다음 B', [base, other]],
        ].map(([name, list]) => (
          <button key={String(name)} onClick={() => void play(list as Source[]).catch(s.error)}>
            {format('{} 듣기', term(String(name)))}
          </button>
        ))}
        <button onClick={() => s.coach.stopTone?.()}>{ui('합성 중지')}</button>
      </div>
      <div className="abx-listen">
        <button disabled={!distinct} onClick={begin}>
          {ui('A · B · 숨긴 소리 X 듣기')}
        </button>
        {!distinct ? (
          <small>{ui('두 소리가 같습니다. 진동 편폭 또는 비교값을 바꾸세요.')}</small>
        ) : quiz ? (
          <>
            <div className="tools">
              <button onClick={() => void play([quiz.x === 0 ? base : other]).catch(s.error)}>
                {ui('X만 다시 듣기')}
              </button>
              {quiz.answer == null &&
                ([0, 1] as const).map((i) => (
                  <button key={i} onClick={() => ask({ ...quiz, answer: i })}>
                    {ui('X는')} {i ? 'B' : 'A'}
                  </button>
                ))}
            </div>
            <p role="status">
              {quiz.answer == null
                ? ui('세 번째 소리가 어느 쪽과 같은지 골라 보세요.')
                : (quiz.answer === quiz.x ? ui('맞았습니다.') + ' ' : ui('다시 비교해 보세요.') + ' ') +
                  ui('X는') +
                  ' ' +
                  (quiz.x ? 'B' : 'A') +
                  ui('입니다.') +
                  ' ' +
                  term(label) +
                  ' ' +
                  (quiz.x ? value : base[key])}
            </p>
          </>
        ) : (
          <small>{ui('합성 소리의 차이를 듣는 연습입니다. 기록에는 남지 않습니다.')}</small>
        )}
      </div>
      <details>
        <summary>{ui('기준음 A 설정')}</summary>
        <div className="fields">
          {params.map(([k, v, a, z, d]) => (
            <Num
              key={k}
              title={term(v)}
              value={base[k]}
              min={a}
              max={z}
              step={d}
              set={(n) => {
                ask(undefined)
                set({ ...base, [k]: n })
              }}
            />
          ))}
        </div>
      </details>
    </Box>
  )
}
export function Spoken({ s }: Props) {
  const c = s.coach,
    b = c.book,
    goal = b.speech ?? startingSpeech
  function begin() {
    c.practice({ kind: '자유 연습', name: '말소리 연습', duration: 0 }, s.prefs.bpm, true)
    s.mix.guide = 0
    s.mix.backing = 0
    c.start({ ...single, intent: '말소리', speech: goal })
  }
  return (
    <Box
      title={ui('말소리 목표')}
      detail={ui(
        '개인 연습용 예시 범위입니다. dBFS는 이 기기의 디지털 입력 크기입니다. 동일한 마이크와 거리에서 비교하세요.',
      )}
    >
      <div className="fields">
        {(['hz', 'level'] as const).map((k) =>
          goal[k].map((n, i) => (
            <Num
              key={k + i}
              title={
                (i ? ui('위쪽') + ' ' : ui('아래쪽') + ' ') + (k === 'hz' ? ui('목표 Hz') : ui('목표 dBFS'))
              }
              min={i ? goal[k][0] + 1 : k === 'hz' ? 50 : -60}
              max={i ? (k === 'hz' ? 1200 : 0) : goal[k][1] - 1}
              value={n}
              set={(v) => c.update({ speech: { ...goal, [k]: i ? [goal[k][0], v] : [v, goal[k][1]] } })}
            />
          )),
        )}
      </div>
      <button onClick={begin}>{ui('목표 띠를 보며 말하기 녹음')}</button>
    </Box>
  )
}
export function SpeechReview({ s, voice, section }: Props & { voice: Frame[]; section: Segment }) {
  const goals = s.conditions?.speech
  if (!goals) return null
  const results = speechStats(voice, section, goals)
  return (
    <Box title={ui('말소리 녹음 결과')} detail={ui('선택 범위의 유효한 유성 프레임을 기준으로 계산합니다.')}>
      {results.length > 0 && (
        <p>
          {ui('유성음')} {results[0].count} / {results[0].observed}
          {ui('프레임')}
        </p>
      )}
      {!results.length ? (
        <p>{ui('측정 가능한 소리를 찾지 못했습니다.')}</p>
      ) : results[0].reason ? (
        <p>
          {term(results[0].reason)} {ui('· 목표 범위 판정을 보류합니다.')}
        </p>
      ) : (
        results.map((v, i) => (
          <div key={i}>
            <b>
              {i ? ui('입력 크기') : ui('높이')}
              {'　'}
              {ui('중앙값')} {v.median.toFixed(1)} {i ? 'dBFS' : 'Hz'}
            </b>
            <p>
              {ui('가운데 80%')}
              {'　'}
              {v.lower.toFixed(1)}~{v.upper.toFixed(1)}
              {'　'}
              {ui('·　목표')} {goals[i ? 'level' : 'hz'].join('~')} {ui('안에')}{' '}
              {Math.round(v.fraction * 100)}%
            </p>
            <small>
              {ui('평균')} {v.mean.toFixed(1)}
              {'　'}
              {ui('·　전체 범위')} {v.min.toFixed(1)}~{v.max.toFixed(1)}
            </small>
          </div>
        ))
      )}
    </Box>
  )
}
export function Expression({
  s,
  voice,
  section,
  audition,
  select,
}: Props & { voice: Frame[]; section: Segment; audition: Audition; select: (cut: Segment) => void }) {
  const events = useMemo(() => gestures(voice, section), [voice, section[0], section[1]])
  const [page, move] = useState(0)
  const pos = page < events.length ? page : 0
  return (
    <details>
      <summary>
        {ui('표현을 다시 들을 곳 ·')} {events.length}
        {ui('개')}
      </summary>
      <p>
        {ui(
          '음높이 모양에서 찾은 후보입니다. 음의 연결, 추적 오류와 장식음을 직접 들어 구분하세요. 점수에는 더하지 않습니다.',
        )}
      </p>
      {events.slice(pos, pos + 8).map((m) => {
        const cut: Segment = [Math.max(section[0], m.from - 0.25), Math.min(section[1], m.end + 0.3)]
        return (
          <div key={m.from} className="coach-item">
            <button
              aria-pressed={audition.playing === m.name + m.from}
              onClick={() => audition.play(m.name + m.from, s.song.student!, cut)}
            >
              {seconds(m.from, true)}　{term(m.name)}
            </button>
            <small>{m.value}</small>
            <button onClick={() => select(cut)}>{ui('이 표현 검토')}</button>
          </div>
        )
      })}
      <div className="tools">
        {pos > 0 && <button onClick={() => move(pos - 8)}>{ui('앞 표지')}</button>}
        {pos + 8 < events.length && <button onClick={() => move(pos + 8)}>{ui('다음 표지')}</button>}
      </div>
    </details>
  )
}
export function LeakCheck({ s }: Props) {
  const song = s.song,
    c = s.conditions
  const [result, set] = useState('')
  const check = () => {
    if (!song.student || !c) return
    const found =
      (c.guide && song.guide && leakage(song.student, song.guide.samples, song.guide.start)) ||
      (c.backing && song.backing && leakage(song.student, song.backing, s.offset))
    set(
      found
        ? format(
            '반복된 유사 신호 {}곳 · 시간 차 {} ms. 이어폰으로 들어 보고 분리 녹음을 시도하세요.',
            found.count,
            found.ms,
          )
        : '일관된 유사 신호를 찾지 못했습니다. 스피커 소리가 섞였을 가능성은 남아 있습니다.',
    )
  }
  if (!c || !song.student || !((c.guide && song.guide) || (c.backing && song.backing))) return null
  return (
    <>
      <button onClick={check}>{ui('반주·시범 유입 확인')}</button>
      {result && (
        <>
          <p role="status">{term(result)}</p>
          <button
            onClick={() => {
              s.stop()
              s.mix.backing = 0
              s.mix.guide = 0
              s.coach.start({ ...single, echo: !!song.guide })
            }}
          >
            {song.guide ? ui('듣고 분리 녹음') : ui('무반주 녹음')}
          </button>
        </>
      )}
    </>
  )
}
