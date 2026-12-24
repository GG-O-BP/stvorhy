import { Command } from '../Command.tsx'
import { PollPanel } from './next/Poll.tsx'
import { ui, term, format } from '../i18n/index.ts'
import { presentations } from './peerAV.ts'
import { canTeach } from './direct.ts'
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { ChevronRight, Mic, Radio, Video, AudioLines } from 'lucide-react'
import { Room } from './room.ts'
import { ClassFilms } from './ClassFilms.tsx'
import { Num, Pick, type Props } from './fields.tsx'
import { answers, prompts } from './classLink.ts'
import { drills } from '../audio/exercises.ts'
import { TurnStrip } from './LiveClass.tsx'
import { clamp } from '../audio/core.ts'
import './classroom.css'

function Pairing({ r }: { r: Room }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [copied, label] = useState('')
  if ((!r.host && r.present.length) || r.phase || r.castBusy || r.proposal || r.tally) return null
  const listen = !r.host && !r.pending
  const ready = r.pending?.state === '연결 중'
  const sendLabel = r.host ? '학생 초대 코드' : '강사용 응답 코드'
  return (
    <section className="admission">
      {r.host && !r.pending && (
        <button disabled={r.busy} onClick={() => r.pair()}>
          {ui('＋ 학생 한 명 초대')}
        </button>
      )}
      {r.outbound && (
        <>
          <small>
            {r.host
              ? format('좌석 {} · 한 명에게만 이 코드를 보여 주세요.', r.pending?.id ?? '—')
              : ui('이 코드를 강사에게 전달하세요. 강사가 수락하면 입장합니다.')}
          </small>
          <label>
            {term(sendLabel)}
            <textarea
              rows={2}
              readOnly
              aria-label={term(sendLabel)}
              ref={ref}
              value={r.outbound}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(r.outbound)
                label('복사했습니다.')
              } catch {
                ref.current?.select()
                label('선택한 코드를 복사하세요.')
              }
            }}
          >
            {ui('코드 복사')}
          </button>
          <small>{term(copied)}</small>
        </>
      )}
      {ready && <small>{ui('연결 중 · 네트워크를 확인하세요.')}</small>}
      {(listen || (r.host && r.outbound && !ready)) && (
        <>
          <label>
            {r.host ? ui('학생 응답 코드') : ui('강사 초대 코드')}
            <textarea
              rows={2}
              aria-label={r.host ? ui('학생 응답 코드') : ui('강사 초대 코드')}
              maxLength={48000}
              spellCheck={false}
              autoComplete="off"
              value={r.inbound}
              onChange={(e) => {
                r.inbound = e.target.value
                r.update()
              }}
            />
          </label>
          <button className="primary" disabled={!r.inbound.trim() || r.busy} onClick={() => r.pair()}>
            {r.host ? ui('입장 수락') : ui('응답 만들기')}
          </button>
        </>
      )}
      {r.pending && (
        <Command
          symbol="cancel"
          label={ui('연결 취소')}
          onClick={() => {
            r.cancelPair()
            label('')
          }}
        />
      )}
      {!r.present.length && (
        <small>
          {ui(
            '수업 상대와 직접 코드를 교환하세요. 코드에 연결 주소가 들어 있습니다. 중계 서버 없이 연결 가능한 네트워크가 필요합니다.',
          )}
        </small>
      )}
    </section>
  )
}

function Stage({ r }: { r: Room }) {
  const video = useRef<HTMLVideoElement>(null)
  const [sound, hear] = useState(false)
  const local = r.host
  const status = local
    ? r.phase
      ? '송출 중'
      : r.media
        ? '나만 보는 미리보기'
        : '송출 꺼짐'
    : r.phase
      ? '강사 시범'
      : '시범 대기'
  const stream = r.media
  const screen = useRef<HTMLVideoElement>(null)
  const output = stream && presentations.get(stream)
  const film = r.phase === 2 ? output?.film : undefined
  useLayoutEffect(() => {
    if (film && screen.current) return film.attach(screen.current)
  }, [film])
  const active = !!stream && (local || !!r.phase)
  useEffect(() => {
    if (output) {
      hear(false)
      return () => {
        void output.voice(false)
      }
    }
    const node = video.current
    if (!node || !active || !stream) {
      hear(false)
      return
    }
    node.srcObject = stream
    node.muted = true
    void node.play().catch(() => {})
    return () => {
      node.pause()
      node.srcObject = null
    }
  }, [active, stream, output])
  return (
    <>
      {active && (
        <div className="broadcast-stage">
          {film && (
            <video
              ref={screen}
              className="cast-picture"
              autoPlay
              muted
              playsInline
              aria-label={ui('강사 실시간 영상')}
            />
          )}
          {!output && (
            <video
              ref={video}
              className={
                stream.getVideoTracks().length && (local || r.phase === 2) ? 'cast-picture' : 'cast-audio'
              }
              autoPlay
              muted={local || !sound}
              playsInline
              aria-label={local ? ui('강사 미리보기') : ui('강사 실시간 영상')}
            />
          )}
          {((local && !stream.getVideoTracks().length) || r.phase === 1) && <AudioLines aria-hidden />}
          <div className="cast-label">
            {term(status)}　·　{local ? ui('강사') : ui('수강생')}
          </div>
        </div>
      )}
      {local ? (
        <div className="tools">
          {!stream && !r.starting && (
            <>
              <button onClick={() => r.preview(true)}>
                <Video /> {ui('카메라·마이크 미리보기')}
              </button>
              <button onClick={() => r.preview(false)}>
                <Mic /> {ui('음성만 준비')}
              </button>
            </>
          )}
          {r.starting && <span>{ui('장치 연결 중')}</span>}
          {stream && (
            <button
              className={r.phase ? 'stop-cast' : 'primary'}
              disabled={r.castBusy || !r.present.length || !!r.pending}
              onClick={() => r.broadcast(video.current)}
            >
              {r.castBusy ? ui('변경 중') : r.phase ? ui('송출 중지') : ui('입장한 학생에게 송출')}
            </button>
          )}
          {!!(stream || r.starting) && <button onClick={() => r.endSource()}>{ui('장치 끄기')}</button>}
        </div>
      ) : (
        active && (
          <button
            className="listen-cast"
            aria-pressed={sound}
            onClick={async () => {
              const node = video.current
              try {
                if (output) await output.voice(!sound)
                else if (node) {
                  node.muted = sound
                  await node.play()
                }
                hear(!sound)
              } catch {
                hear(false)
                r.error = '소리 재생을 허용하세요.'
                r.update()
              }
            }}
          >
            {sound ? ui('강사 음소거') : ui('강사 소리 켜기')}
          </button>
        )
      )}
      {local && (
        <small>
          {r.phase
            ? ui('현재 입장한 학생에게 실시간으로 전달 중입니다. 추가 초대 전 송출을 멈추세요.')
            : ui(
                '강사 본인의 시범만 송출하세요. 학생이나 다른 음원이 들어오지 않게 하고 이어폰을 사용하세요.',
              )}
        </small>
      )}
    </>
  )
}

function Rehearsal({ r, s }: Props & { r: Room }) {
  const [plan, set] = useState({ drill: 1, root: 60, bpm: Math.round(clamp(s.prefs.bpm, 40, 220)) })
  const view = useRef<HTMLDivElement>(null)
  const first = r.present[0],
    entered = first?.selection === '준비'
  const entry = r.proposal
  useEffect(() => {
    if (entry) view.current?.scrollIntoView({ block: 'center' })
  }, [entry, !!r.turn])
  if (!first) return null
  return (
    <div className="class-pulse" ref={view}>
      {r.host && !entry && (
        <>
          <h4>{ui('함께 부를 음형')}</h4>
          <Pick
            title={ui('그룹 음형')}
            items={drills.map((d) => d.name)}
            value={drills[plan.drill].name}
            set={(v) => set({ ...plan, drill: drills.findIndex((d) => d.name === v) })}
          />
          <div className="fields">
            <Num
              title={ui('그룹 시작음 (MIDI)')}
              min={36}
              max={84}
              value={plan.root}
              set={(root) => set({ ...plan, root })}
            />
            <Num
              title={ui('그룹 BPM')}
              min={40}
              max={220}
              value={plan.bpm}
              set={(bpm) => set({ ...plan, bpm })}
            />
          </div>
          <button className="primary" disabled={!!r.pending || r.working} onClick={() => r.ready(plan)}>
            {ui('전원에게 음형 제안')}
          </button>
        </>
      )}
      {entry && (
        <>
          <TurnStrip
            cue={entry.cue}
            style={s.coach.naming}
            state={
              r.host
                ? ui('준비') + ' ' + r.waiting.length + ' / ' + r.present.length
                : entered
                  ? '시작 대기'
                  : '참여할까요?'
            }
            turn={r.turn}
          />
          <div className="tools">
            {!r.turn &&
              (r.host ? (
                <button
                  className="primary"
                  disabled={!r.waiting.length || r.working}
                  onClick={() => r.conduct()}
                >
                  {ui('준비한 학생과 시작')}
                </button>
              ) : (
                !entered && (
                  <button className="primary" disabled={!first.timing || r.working} onClick={() => r.ready()}>
                    {ui('참여 준비')}
                  </button>
                )
              ))}
            <button className="stop-cast" onClick={() => r.cancel()}>
              {r.host ? ui('모두 중지') : r.turn ? ui('내 연습 중지') : ui('이번 차례 건너뛰기')}
            </button>
          </div>
          <small>
            A4 {entry.tuning}{' '}
            {ui(
              'Hz · 각자 기기에서 두 박, 시범, 두 박, 반주를 재생합니다. 실제 출력 시각은 다를 수 있습니다.',
            )}
          </small>
        </>
      )}
      {!r.host && (
        <small>
          {first.timing
            ? ui('연결 왕복 약') +
              ' ' +
              Math.round(first.timing.travel) +
              ' ' +
              ui('ms · 재생 장치 지연 별도')
            : ui('강사 시계 확인 중')}
        </small>
      )}
    </div>
  )
}

export function Classroom({ s, host, exit }: Props & { host: boolean; exit: () => void }) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  const [room] = useState(() => new Room(host, s, refresh))
  const r = room
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    const body = heading.current?.closest('.dialog-body')
    if (body) body.scrollTop = 0
    window.addEventListener('pagehide', r.close)
    document.addEventListener('visibilitychange', r.hide)
    return () => {
      window.removeEventListener('pagehide', r.close)
      document.removeEventListener('visibilitychange', r.hide)
      r.close()
    }
  }, [r])
  const seats = r.present
  return (
    <div className="coach active-room">
      <div className="room-head">
        <div>
          <small>
            <Radio aria-hidden /> {ui('실시간 그룹 수업')}
          </small>
          <h3 tabIndex={-1} ref={heading}>
            {host ? ui('강사석') : ui('수강석')}
            <span>{host ? seats.length + ui('명 입장') : seats.length ? ui('연결됨') : ui('입장 전')}</span>
          </h3>
        </div>
        <div className="tools">
          {host && !!(r.phase || r.castBusy) && (
            <button className="stop-cast" onClick={() => r.endSource()}>
              {ui('송출·장치 끄기')}
            </button>
          )}
          <button
            onClick={() => {
              r.close()
              exit()
            }}
          >
            {host ? ui('수업 종료') : ui('나가기')}
          </button>
        </div>
      </div>
      {r.error && <p role="alert">{term(r.error)}</p>}
      {!host && (
        <small>{ui('학생의 카메라와 마이크는 사용하지 않습니다. 누른 신호만 강사에게 전달합니다.')}</small>
      )}
      <PollPanel r={r} />
      {seats.length > 0 && (
        <section className="attendance">
          {host && (
            <div className="seats" role="list" aria-label={ui('수업 좌석')}>
              {seats.map((v) => (
                <div role="listitem" key={v.id}>
                  <b>{String(v.id).padStart(2, '0')}</b>
                  <span>{r.proposal ? term(v.selection) : ui('입장')}</span>
                  <strong>{v.response || '—'}</strong>
                  <button aria-label={v.id + ui('번 연결 해제')} onClick={() => v.close()}>
                    {ui('해제')}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="tools">
            {(host ? prompts : answers).map((word, i) => (
              <button key={word} onClick={() => r.signal(i)}>
                {term(word)}
              </button>
            ))}
          </div>
        </section>
      )}
      {r.message && <p role="status">{typeof r.message === 'function' ? r.message() : term(r.message)}</p>}
      <Pairing r={r} />
      <Stage r={r} />
      <Rehearsal r={r} s={s} />
      <ClassFilms s={s} stream={host ? r.media : undefined} locked={!!r.proposal || !!r.phase} />
    </div>
  )
}

export function ClassEntry({ join }: { join: (host: boolean) => void }) {
  return (
    <section className="coach-box">
      <h3>{ui('실시간 그룹 수업')}</h3>
      <p>{ui('강사의 시범을 보고 두 박 뒤 함께 부릅니다. 내 소리는 내 기기에만 남습니다.')}</p>
      {!canTeach ? (
        <p>
          {ui('이 WebView는 실시간 수업을 지원하지 않습니다. WebRTC를 지원하는 브라우저에서 열어 주세요.')}
        </p>
      ) : (
        <div className="tools">
          <button data-join="teacher" onClick={() => join(true)}>
            {ui('그룹 수업 열기')} <ChevronRight />
          </button>
          <button data-join="student" onClick={() => join(false)}>
            {ui('학생으로 참가')} <ChevronRight />
          </button>
        </div>
      )}
    </section>
  )
}
