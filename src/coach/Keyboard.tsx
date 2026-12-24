import { Command } from '../Command.tsx'
import { ui, format, term } from '../i18n/index.ts'
import { canPair } from './direct.ts'
import { useRef, useState, useEffect, useLayoutEffect } from 'react'
import { lessonSignals, keys, keyLabel, KeyLink, strike, toPattern, type KeyStroke } from './keys.ts'
import { PhrasePreview } from './PhrasePreview.tsx'
import type { ReceivedPhrase } from './keyProtocol.ts'
import { attachMidi, hasMidi, MidiKeys, midiDefault, type MidiPort, type MidiRoute } from './midi.ts'
import { LiveClass } from './LiveClass.tsx'
import { Pick, type Props } from './fields.tsx'
import type { Pattern } from './book.ts'
import { clamp, freq } from '../audio/core.ts'

type Press = { release: () => void; event: KeyStroke; timer: number }
export function Keyboard({
  s,
  pattern,
  edit,
}: Props & { pattern: Pattern; edit: (next: Partial<Pattern>) => void }) {
  const [cue, signalLesson] = useState<{ label: string; bpm: number }>()
  const scroller = useRef<HTMLDivElement>(null),
    link = useRef<KeyLink | undefined>(undefined),
    access = useRef<(() => void) | undefined>(undefined)
  const active = useRef(new Map<string, Press>()),
    take = useRef<KeyStroke[]>([]),
    recording = useRef(false)
  const [last, heard] = useState(pattern.root),
    [mode, choose] = useState('음형에 추가'),
    [status, setStatus] = useState(''),
    [inbound, enter] = useState(''),
    [signal, show] = useState(''),
    [busy, wait] = useState(false),
    [listening, listen] = useState(false),
    [midi, device] = useState(''),
    [pedal, setPedal] = useState(false),
    [ports, setPorts] = useState<MidiPort[]>([]),
    [route, chooseRoute] = useState(midiDefault),
    [routing, expand] = useState(false),
    [inbox, receivePhrase] = useState<ReceivedPhrase[]>([]),
    [shared, receipt] = useState(''),
    [latency, measure] = useState<number>(),
    [pressed, down] = useState<number[]>([])
  const delivery = inbox[0]
  const options = useRef({ pattern, edit, mode })
  options.current = { pattern, edit, mode }
  const style = s.coach.book.naming
  const sounding = [...new Set(pressed)].sort((a, b) => a - b)
  function move(n: number) {
    const box = scroller.current
    if (!box) return
    box.scrollLeft = (keys[clamp(n, 21, 108) - 21].left + 0.5) * 36 - box.clientWidth / 2
  }
  useLayoutEffect(() => {
    const obs = new ResizeObserver(() => move(pattern.root))
    obs.observe(scroller.current!)
    move(pattern.root)
    return () => obs.disconnect()
  }, [pattern.root])
  function stop(id: string, when = performance.now()) {
    const voice = active.current.get(id)
    if (!voice) return
    voice.event.end = Math.max(voice.event.start + 1, when)
    voice.release()
    clearTimeout(voice.timer)
    active.current.delete(id)
    down(Array.from(active.current.values(), (p) => p.event.note))
    if (
      !id.startsWith('peer') &&
      !Array.from(active.current).some(
        ([key, other]) => !key.startsWith('peer') && other.event.note === voice.event.note,
      )
    )
      link.current?.send(voice.event.note, 0, voice.event.end)
  }
  function silence() {
    midiKeys.current?.reset()
    for (const id of active.current.keys()) stop(id)
  }
  function audio() {
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    if (ctx.state === 'suspended') void ctx.resume().catch(s.error)
    return ctx
  }
  function press(id: string, n: number, v: number, when = performance.now()) {
    stop(id, when)
    if (!Number.isInteger(n) || n < 21 || n > 108 || v <= 0 || s.liveOn || s.stage) return
    if (active.current.size >= 16) stop(active.current.keys().next().value!)
    const ctx = audio()
    const event = { note: n, velocity: v, start: when, end: 0 }
    const keyboard = options.current
    if (recording.current && take.current.length < 512) take.current.push(event)
    else if (!recording.current && !id.startsWith('peer')) {
      if (keyboard.mode === '음형에 추가') {
        // MIDI messages in a chord may arrive before React's next render.
        const score = (keyboard.pattern.score + ' ' + (n - keyboard.pattern.root)).trim()
        keyboard.pattern = { ...keyboard.pattern, score }
        keyboard.edit({ score })
      }
      if (keyboard.mode === '시작 음 지정') keyboard.edit({ root: n })
    }
    if (!id.startsWith('peer')) link.current?.send(n, v, when)
    active.current.set(id, {
      release: strike(ctx, n, v, s.prefs.a4),
      event,
      timer: window.setTimeout(() => stop(id), 9000),
    })
    heard(n)
    if (id.startsWith('peer') || id.startsWith('midi')) move(n)
    down(Array.from(active.current.values(), (p) => p.event.note))
  }
  const latest = useRef(press)
  latest.current = press
  const midiKeys = useRef<MidiKeys | null>(null)
  midiKeys.current ??= new MidiKeys((id, n, v, when) => latest.current(id, n, v, when), setPedal)
  function filter(next: MidiRoute) {
    midiKeys.current?.filter(next)
    chooseRoute(next)
  }
  function clearMidi() {
    access.current = undefined
    device('')
    filter(midiDefault)
    setPorts([])
    expand(false)
  }
  function unplug() {
    access.current?.()
    clearMidi()
  }
  useEffect(() => {
    window.addEventListener('blur', silence)
    return () => {
      window.removeEventListener('blur', silence)
      silence()
      unplug()
      link.current?.close()
    }
  }, [])
  function attach() {
    audio()
    device('MIDI 확인 중')
    access.current = attachMidi(midiKeys.current!, (count, names) => {
      setPorts(names ?? [])
      if (count == null || count < 0) {
        clearMidi()
        s.notify(count === -1 ? '앱을 떠나 MIDI 연결을 해제했습니다.' : 'MIDI 권한 또는 기기를 확인하세요.')
      } else device(format('MIDI 입력 {}개', count))
    })
  }
  function releasePeer() {
    for (const id of active.current.keys()) if (id.startsWith('peer')) stop(id)
    signalLesson(undefined)
    measure(undefined)
    receipt('')
  }
  function disconnect() {
    link.current?.close()
    link.current = undefined
    releasePeer()
    show('')
    enter('')
    setStatus('')
    wait(false)
  }
  async function pair(offer: boolean) {
    audio()
    wait(true)
    let k = link.current
    try {
      k ??= new KeyLink({
        receive: (n, v, when) => latest.current('peer' + n, n, v, when),
        reset: releasePeer,
        state: (text) => {
          if (link.current !== k) return
          if (text === '건반 연결 종료') disconnect()
          if (text === '건반 연결됨') {
            enter('')
            show('')
          }
          setStatus(text)
        },
        cue: (label, bpm) => signalLesson({ label, bpm }),
        latency: measure,
        // A second send must not interrupt a preview or change what the user is about to save.
        phrase: (next) =>
          receivePhrase((items) => (items.length < 8 ? [...items, next] : [...items.slice(0, 7), next])),
        delivered: () => receipt('상대 기기에 도착'),
      })
      link.current = k
      const code = await k.exchange(offer ? '' : inbound)
      if (link.current === k && !k.open) {
        show(code)
        enter('')
        setStatus(
          code
            ? offer
              ? '초대 코드를 상대에게 전달하세요.'
              : '응답 코드를 초대한 사람에게 전달하세요.'
            : '상대의 연결을 기다립니다.',
        )
      }
    } catch {
      if (k !== link.current) return
      if (!signal) disconnect()
      setStatus('연결에 실패했습니다. 코드와 네트워크를 확인하세요.')
    } finally {
      if (k === link.current) wait(false)
    }
  }
  function share() {
    try {
      if (link.current?.share(pattern)) receipt('수신 확인 중')
      else receipt('연결을 확인하세요.')
    } catch (e) {
      receipt((e as Error).message)
    }
  }
  useEffect(() => {
    receipt('')
  }, [pattern.root, pattern.bpm, pattern.score])
  const connected = status === '건반 연결됨',
    checking = status === '건반 연결 확인 중'
  const missing = route.port && !ports.some((p) => p.id === route.port)
  return (
    <div className="concert">
      <div className="fields">
        <Pick
          title={ui('88건반')}
          items={['음형에 추가', '시작 음 지정', '자유 연주']}
          value={mode}
          set={choose}
        />
        <output aria-live="polite">
          <b>{keyLabel(last, style)}</b>　{freq(last, s.prefs.a4).toFixed(1)} Hz
        </output>
      </div>
      <div className="octaves" role="group" aria-label={ui('건반 위치')}>
        {[21, 36, 48, 60, 72, 84, 96, 108].map((n) => (
          <button key={n} aria-label={keyLabel(n, style) + ' ' + ui('위치')} onClick={() => move(n)}>
            {keyLabel(n, style)}
          </button>
        ))}
      </div>
      <div className="concert-window" ref={scroller}>
        <div className="piano grand" role="group" aria-label={ui('A0부터 C8까지')}>
          {keys.map(({ n, black, left }) => (
            <button
              type="button"
              key={n}
              style={{ left: left * 36 }}
              className={black ? 'black' : ''}
              aria-label={keyLabel(n, style) + ' ' + ui('건반')}
              data-note={n}
              aria-pressed={pressed.includes(n)}
              data-playing={pressed.includes(n)}
              title={keyLabel(n, style)}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                press(
                  'hand' + e.pointerId,
                  n,
                  e.pressure && e.pointerType === 'pen' ? Math.max(1, Math.round(e.pressure * 127)) : 92,
                )
              }}
              onLostPointerCapture={(e) => stop('hand' + e.pointerId)}
              onPointerUp={(e) => stop('hand' + e.pointerId)}
              onPointerCancel={(e) => stop('hand' + e.pointerId)}
              onClick={(e) => {
                if (!e.detail) {
                  press('keyboard' + n, n, 88)
                  setTimeout(() => stop('keyboard' + n), 440)
                }
              }}
            >
              {keyLabel(n, style)}
            </button>
          ))}
        </div>
      </div>
      <div className="tools">
        <button
          aria-pressed={listening}
          onClick={() => {
            silence()
            if (!listening) {
              take.current = []
              audio()
            } else {
              const score = toPattern(take.current, pattern.root, pattern.bpm)
              if (score) edit({ score })
            }
            recording.current = !listening
            listen(!listening)
          }}
        >
          {listening ? ui('연주를 음형에 적용') : ui('연주 길이와 쉼 기록')}
        </button>
        {listening && (
          <Command
            symbol="cancel"
            label={ui('연주 취소')}
            onClick={() => {
              recording.current = false
              listen(false)
              silence()
            }}
          />
        )}
        {hasMidi && (
          <button onClick={midi ? unplug : attach}>
            {midi ? midi + ' ' + ui('· 해제') : ui('MIDI 건반 연결')}
          </button>
        )}
      </div>
      {midi && (
        <div className="key-voices" aria-live="polite">
          {midi === 'MIDI 입력 0개' || midi === 'MIDI 확인 중' ? (
            <span>
              {midi === 'MIDI 입력 0개'
                ? ui('건반을 연결하면 입력이 자동으로 표시됩니다.')
                : ui('건반을 찾고 있습니다.')}
            </span>
          ) : (
            <>
              <strong data-held={pedal}>{pedal ? ui('페달 밟음') : ui('페달 뗌')}</strong>
              {sounding.length ? (
                <>
                  <b>{sounding.map((n) => keyLabel(n, style)).join('　')}</b>
                  {sounding.length === 2 && (
                    <span>
                      {sounding[1] - sounding[0]}
                      {ui('반음')}
                    </span>
                  )}
                </>
              ) : (
                <span>{ui('한 음은 최대 9초간 유지됩니다.')}</span>
              )}
            </>
          )}
          <button aria-expanded={routing} onClick={() => expand(!routing)}>
            {ui('MIDI 설정')}
          </button>
        </div>
      )}
      {midi && routing && (
        <div className="midi-route">
          <label>
            {ui('입력 건반')}
            <select
              aria-label={ui('입력 건반')}
              value={route.port}
              onChange={(e) => filter({ ...route, port: e.target.value })}
            >
              <option value="">{ui('모든 건반')}</option>
              {missing && <option value={route.port}>{ui('분리된 건반')}</option>}
              {ports.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name ? p.number + ' · ' + p.name : ui('입력') + ' ' + p.number}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ui('MIDI 채널')}
            <select
              aria-label={ui('MIDI 채널')}
              value={route.channel}
              onChange={(e) => filter({ ...route, channel: Number(e.target.value) })}
            >
              <option value={0}>{ui('전체')}</option>
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={route.reverse}
              onChange={(e) => filter({ ...route, reverse: e.target.checked })}
            />
            {ui('페달 극성 반전')}
          </label>
          <button onClick={() => midiKeys.current?.reset()}>{ui('MIDI 소리 끄기')}</button>
        </div>
      )}
      {missing && (
        <small>{ui('선택한 건반이 분리되었습니다. 다시 연결하거나 다른 입력을 선택하세요.')}</small>
      )}
      {listening && (
        <small>
          {ui(
            '연결한 건반도 기록합니다. 동시에 친 음은 가장 높은 음을 남기고 16분음표 단위로 바꿉니다. 적용하면 아래 음형을 교체합니다.',
          )}
        </small>
      )}
      <details>
        <summary>
          {ui('원격 건반 연결')}
          <span>
            {connected ? ' ' + ui('· 연결됨') : checking ? ' ' + ui('· 확인 중') : ''}
            {delivery ? ' ' + ui('· 받은 음형') : ''}
          </span>
        </summary>
        <div className="key-link" hidden={!status && !link.current}>
          <span role="status">{term(status)}</span>
          {connected && (
            <span>
              {!link.current?.enhanced
                ? ui('기본 연결')
                : latency == null
                  ? ui('시각 확인 중')
                  : ui('최근 최소 왕복') + ' ' + latency + ' ms'}
            </span>
          )}
          {link.current && <button onClick={disconnect}>{ui('건반 연결 해제')}</button>}
          {!link.current && status === '건반 연결 종료' && (
            <button onClick={() => pair(true)} disabled={busy}>
              {ui('초대 코드 만들기')}
            </button>
          )}
        </div>
        {delivery && (
          <PhrasePreview
            delivery={delivery}
            s={s}
            discard={() => receivePhrase((items) => items.slice(1))}
            remaining={inbox.length - 1}
            apply={listening ? undefined : edit}
          />
        )}
        {!connected && !checking && (
          <p>
            {ui(
              '직접 연결 가능한 두 기기에서 초대와 응답 코드를 차례로 교환하세요. 연결 주소가 담긴 코드는 수업 상대에게만 보내세요. 건반의 음과 세기, 연주 시각, 수업 신호와 선택한 연습의 음표·빠르기·수락 여부를 공유합니다. 마이크와 개인 기록은 전송하지 않습니다.',
            )}
          </p>
        )}
        {!canPair ? (
          <p>
            {ui('이 기기의 WebView는 직접 연결을 지원하지 않습니다. 같은 네트워크의 웹 실행본을 사용하세요.')}
          </p>
        ) : (
          <>
            {!link.current && status !== '건반 연결 종료' && (
              <button onClick={() => pair(true)} disabled={busy}>
                {ui('초대 코드 만들기')}
              </button>
            )}
            {signal && (
              <>
                <label>
                  {ui('내 건반 코드')}
                  <textarea
                    aria-label={ui('내 건반 코드')}
                    readOnly
                    value={signal}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
                <button
                  onClick={() =>
                    navigator.clipboard
                      .writeText(signal)
                      .then(() => s.notify('코드를 복사했습니다.'))
                      .catch(() => s.notify('코드를 선택해 복사하세요.'))
                  }
                >
                  {ui('코드 복사')}
                </button>
              </>
            )}
            {!connected && !checking && (
              <>
                <label>
                  {ui('상대 건반 코드')}
                  <textarea
                    aria-label={ui('상대 건반 코드')}
                    value={inbound}
                    maxLength={32000}
                    onChange={(e) => enter(e.target.value)}
                  />
                </label>
                <button disabled={busy || !inbound.trim()} onClick={() => pair(false)}>
                  {ui('코드 연결')}
                </button>
              </>
            )}
            {connected && link.current?.enhanced && (
              <div className="share-score">
                <button onClick={share} disabled={listening}>
                  {ui('현재 음형 보내기')}
                </button>
                <small aria-live="polite">{term(shared) || ui('첫 조 한 번 · 제목과 가사 제외')}</small>
              </div>
            )}
            {connected && (
              <section className="live-cues" aria-label={ui('실시간 수업')}>
                <strong aria-live="polite">
                  {cue
                    ? ui('상대 ·') + ' ' + term(cue.label) + '　' + cue.bpm + ' BPM'
                    : ui('실시간 수업 · 신호 대기')}
                </strong>
                <p>{ui('신호와 현재 빠르기를 보냅니다. 훈련 화면을 떠나면 연결이 닫힙니다.')}</p>
                {cue && cue.bpm !== pattern.bpm && (
                  <button onClick={() => edit({ bpm: cue.bpm })}>{ui('상대 BPM 적용')}</button>
                )}
                <div className="tools">
                  {lessonSignals.map((label, i) => (
                    <button key={i} onClick={() => link.current?.cue(i, pattern.bpm)}>
                      {term(label)} {ui('전달')}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {status === '건반 연결됨' && link.current && (
              <LiveClass link={link.current} s={s} root={pattern.root} bpm={pattern.bpm} />
            )}
          </>
        )}
      </details>
    </div>
  )
}
