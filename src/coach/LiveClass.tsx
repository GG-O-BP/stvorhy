import { ui, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { SR, clamp } from '../audio/core.ts'
import { drills, exercise } from '../audio/exercises.ts'
import { Num, Pick, type Props } from './fields.tsx'
import { keyLabel, type KeyLink, type LessonCue } from './keys.ts'

export function prepare(ctx: AudioContext, cue: LessonCue, tuning: number) {
  const { drill, root, bpm } = cue,
    beat = 60 / bpm
  const song = exercise(drill, root, bpm, 1, false, tuning)
  function buffer(samples: Float32Array) {
    const b = ctx.createBuffer(1, samples.length, SR)
    b.getChannelData(0).set(samples)
    return b
  }
  const guide = buffer(song.guide!.samples),
    backing = buffer(song.backing!)
  const tick = buffer(
    Float32Array.from(
      { length: Math.floor(SR * 0.09) },
      (_, i) => 0.16 * Math.sin((2 * Math.PI * 960 * i) / SR) * Math.exp(-i / (SR * 0.016)),
    ),
  )
  const unit = beat * (drills[drill].beats ?? 1),
    span = unit * drills[drill].seq.length
  // Both turns run on one audio clock. Place the 240 ms lead-in before each first beat.
  return (draw: (turn: Turn) => void, done: () => void, delay = 0.12) => {
    const t = ctx.currentTime + delay,
      cycle = span + beat * 2
    const sources: AudioBufferSourceNode[] = []
    function play(buf: AudioBuffer, when: number) {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.connect(ctx.destination)
      src.start(when)
      sources.push(src)
    }
    for (const round of [0, 1]) {
      const start = t + cycle * round
      play(tick, start)
      play(tick, start + beat)
      play(backing, start + 2 * beat - 0.24)
      if (!round) play(guide, start + 2 * beat - 0.24)
    }
    const update = () => {
      const dt = Math.max(0, ctx.currentTime - t)
      if (dt >= 2 * cycle + 0.5) {
        done()
        return
      }
      const reply = dt >= cycle,
        time = dt - (reply ? cycle : 0) - 2 * beat
      draw({
        label: time < 0 ? (reply ? '내 차례 준비' : '시범 준비') : reply ? '내 차례 · 반주' : '시범 듣기',
        index: time < 0 ? -1 : Math.floor(time / unit),
        count: time < 0 ? Math.ceil(-time / beat) : 0,
        position: clamp(time / span, 0, 1),
      })
    }
    const timer = window.setInterval(update, 35)
    update()
    return () => {
      window.clearInterval(timer)
      for (const node of sources) {
        node.stop()
        node.disconnect()
      }
    }
  }
}
export type Turn = { label: string; index: number; count: number; position: number }
type Invitation = { cue: LessonCue; start?: ReturnType<typeof prepare> }

export function LiveClass({ s, link, root, bpm }: Props & { link: KeyLink; root: number; bpm: number }) {
  const [plan, change] = useState<LessonCue>({
    drill: 1,
    root: clamp(root, 36, 84),
    bpm: clamp(bpm, 40, 220),
  })
  const [state, status] = useState(''),
    [turn, draw] = useState<Turn>()
  const session = useRef<Invitation | undefined>(undefined),
    stop = useRef<(() => void) | undefined>(undefined)
  const cue = session.current?.cue ?? plan
  const drill = drills[cue.drill]
  const display = useRef<HTMLDivElement>(null)
  function clear(message: string) {
    session.current = undefined
    stop.current?.()
    stop.current = undefined
    if (s.coach.stopTone === halt) s.coach.stopTone = undefined
    draw(undefined)
    status(message)
  }
  const halt = useRef(() => clear('수업 연습 중지')).current
  function sendStop() {
    link.cue(6, cue.bpm)
    halt()
  }
  function begin(start: ReturnType<typeof prepare>, deadline?: number) {
    s.coach.stopTone?.()
    status('실시간 교대')
    stop.current = start(
      draw,
      () => clear('두 차례 완료'),
      deadline == null ? undefined : Math.max(0, (deadline - performance.now()) / 1000),
    )
    s.coach.stopTone = halt
  }
  useEffect(() => {
    link.onstop = halt
    link.onlesson = (received, accepted, deadline) => {
      const invite = session.current
      if (accepted) {
        if (
          !invite?.start ||
          stop.current ||
          received.drill !== invite.cue.drill ||
          received.root !== invite.cue.root ||
          received.bpm !== invite.cue.bpm
        )
          return
        if (s.liveOn || s.mode || s.stage || s.ctx?.state !== 'running' || s.modal !== 'coach') {
          link.cue(6, received.bpm)
          clear('재생 중인 작업을 마치고 다시 연결하세요.')
          return
        }
        begin(invite.start, deadline)
      } else if (!invite) {
        session.current = { cue: received }
        status('상대의 제안')
      } else if (!stop.current && invite.start) {
        link.cue(6, received.bpm)
        clear('동시에 제안했습니다. 한 사람이 다시 보내세요.')
      }
    }
    window.addEventListener('pagehide', sendStop)
    return () => {
      window.removeEventListener('pagehide', sendStop)
      link.onlesson = link.onstop = undefined
      if (session.current) link.cue(6, session.current.cue.bpm)
      halt()
    }
  }, [link])
  useEffect(() => {
    if (state === '실시간 교대' || state === '상대의 제안')
      display.current?.scrollIntoView({ block: 'center' })
  }, [state])
  async function request(accept: boolean) {
    if (s.mode || s.liveOn || s.stage) {
      s.notify('사용 중인 연습을 먼저 마치세요.')
      return
    }
    const invite = accept ? session.current : ({ cue: plan, start: undefined } as Invitation)
    if (!invite) return
    session.current = invite
    status('준비 중')
    try {
      const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
      await ctx.resume()
      if (session.current !== invite) return
      if (s.mode || s.liveOn || s.stage || s.modal !== 'coach') {
        sendStop()
        return
      }
      invite.start = prepare(ctx, invite.cue, s.prefs.a4)
      const deadline = accept ? link.deadline() : undefined
      if (!link.lesson(invite.cue, accept, deadline)) throw Error()
      if (accept) begin(invite.start, deadline)
      else status('상대 수락 대기')
    } catch {
      link.cue(6, invite.cue.bpm)
      clear('소리와 건반 연결을 확인한 뒤 다시 시도하세요.')
    }
  }
  return (
    <section className="lesson-broadcast" aria-label={ui('실시간 교대 연습')}>
      <h4>{ui('실시간 교대 연습')}</h4>
      {!session.current && (
        <>
          <div className="fields">
            <Pick
              title={ui('함께 할 음형')}
              value={drill.name}
              set={(v) => change({ ...plan, drill: drills.findIndex((d) => d.name === v) })}
              items={drills.map((d) => d.name)}
            />
            <Num
              title={ui('교대 시작음 (MIDI)')}
              min={36}
              max={84}
              value={plan.root}
              set={(root) => change({ ...plan, root })}
            />
            <Num
              title={ui('교대 BPM')}
              min={40}
              max={220}
              value={plan.bpm}
              set={(bpm) => change({ ...plan, bpm })}
            />
          </div>
          <p>
            {ui(
              '상대가 수락하면 양쪽에서 두 박 뒤 시범을 재생합니다. 다음 두 박 후에 반주에 맞춰 부르세요. 각 기기의 조율과 통신 지연에 따라 차이가 생길 수 있습니다.',
            )}
          </p>
        </>
      )}
      <div ref={display}>
        <TurnStrip cue={cue} style={s.coach.naming} turn={turn} state={state} />
      </div>
      <div className="tools">
        {!session.current && <button onClick={() => request(false)}>{ui('교대 연습 제안')}</button>}
        {state === '상대의 제안' && <button onClick={() => request(true)}>{ui('수락하고 함께 시작')}</button>}
        {session.current && (
          <button onClick={sendStop}>{turn ? ui('양쪽 재생 중지') : ui('교대 제안 취소')}</button>
        )}
      </div>
    </section>
  )
}

export function TurnStrip({
  cue,
  style,
  turn,
  state,
}: {
  cue: LessonCue
  style: number
  turn?: Turn
  state: string
}) {
  const drill = drills[cue.drill],
    name = (n: number) => keyLabel(n, style)
  return (
    <div className="cue-stage">
      <small>
        {term(drill.name)}　{name(cue.root)}　{cue.bpm} BPM
      </small>
      <strong aria-live="polite">{term(turn?.label) || term(state) || ui('시범 → 내 차례')}</strong>
      <b>
        {turn?.count || (turn && drill.seq[turn.index] != null ? name(cue.root + drill.seq[turn.index]) : '')}
      </b>
      <svg viewBox="0 0 320 62" aria-label={ui('교대 음형 진행')}>
        {drill.seq.map((n, i) => (
          <path
            key={i}
            d={`M${(320 * i) / drill.seq.length} ${54 - n * 3.85}h${320 / drill.seq.length - 2}`}
            strokeWidth="5"
            stroke={i === turn?.index ? '#bbfc72' : '#94aba7'}
          />
        ))}
        {turn && <path d={'M' + 320 * turn.position + ' 0v62'} strokeWidth="1.5" stroke="#fff" />}
      </svg>
      <span>{term(drill.guide)}</span>
    </div>
  )
}
