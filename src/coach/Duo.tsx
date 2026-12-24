import { tr } from './tools/catalog.ts'
import { twoChannelCapture, type Duet } from './tools/duet.ts'
import { ui, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { frame, PitchState } from '../audio/dsp.ts'
import { clamp, midi, type Frame } from '../audio/core.ts'
import { Box, Num, Pick, type Props } from './fields.tsx'
import { keyLabel } from './keys.ts'
import { Plot } from './Plot.tsx'
import { percentile, voiced } from './analysis.ts'
import { PairCheck, RelativeTiming, type Alignment } from './inputPair.ts'

type Monitor = '화음' | '분리 점검' | '시차 점검'
const signed = (d: number) => (d > 0 ? '+' : '') + d

function Timing({ alignment: { count, lag, change, span, unstable } }: { alignment: Alignment }) {
  return (
    <>
      <strong>
        {ui('입력 2의 시차')}
        {lag == null
          ? ui('대기')
          : Math.abs(lag) < 0.05
            ? '0.0 ms'
            : Math.abs(lag).toFixed(1) + ' ms ' + (lag > 0 ? ui('늦음') : ui('빠름'))}
      </strong>
      <p>
        {count}
        {ui('회 감지 ·')} {span.toFixed(1)}
        {ui('초')}
        {unstable
          ? ' ' + ui('· 시차가 불안정합니다.')
          : change == null
            ? ' ' + ui('· 5초 이상, 6회 이상 필요')
            : ' ' + ui('· 시차 변화') + ' ' + signed(Math.round(change * 10) / 10) + ' ms'}
      </p>
      <small>
        {ui(
          '두 마이크를 고정하고 같은 자리에서 가볍게 손뼉을 여러 번 쳐 보세요. 공통 소리의 도착 차이로, 노래의 박자 차이를 뜻하지 않습니다.',
        )}
      </small>
    </>
  )
}

function Separation({ pair, gate }: { pair: Frame[][]; gate: number }) {
  const [part, choose] = useState(0)
  const [since, begin] = useState(() => pair[0].at(-1)!.t)
  const [a, b] = [pair[part], pair[1 - part]]
  const now = a.at(-1)!.t
  const differences = a.flatMap((v, i) =>
    v.t >= Math.max(since, now - 1.5) && v.level > gate && voiced(v) && v.peak < -0.5 && b[i].peak < -0.5
      ? [v.level - Math.max(-90, b[i].level)]
      : [],
  )
  const value = differences.length >= 14 ? Math.round(percentile(differences)) : undefined
  return (
    <>
      <div className="tools">
        {[0, 1].map((i) => (
          <button
            key={i}
            aria-pressed={part === i}
            onClick={() => {
              choose(i)
              begin(now)
            }}
          >
            {ui('성부')} {i + 1}
            {ui('만 노래')}
          </button>
        ))}
      </div>
      <strong>
        {value == null
          ? ui('한 사람의 소리를 기다립니다')
          : (part === 0 ? ui('입력 1이') + ' ' : ui('입력 2가') + ' ') +
            (value === 0 ? ui('같은 크기') : Math.abs(value) + ' dB ' + (value > 0 ? ui('큼') : ui('작음')))}
      </strong>
      <small>
        {ui(
          '선택한 사람만 한 음을 내세요. 최근 1.5초간 두 입력의 음량 차이입니다. 크기가 비슷하면 마이크 위치와 배선을 확인하세요.',
        )}
      </small>
    </>
  )
}

const poll = 35
type Source = '스테레오 좌우' | '두 장치'
export function Duo({ s, onPair }: Props & { onPair?: (pair: Duet) => Promise<void> }) {
  const [consent, approve] = useState([false, false])
  const [saving, save] = useState(false)
  const finish = useRef<(() => Promise<void>) | undefined>(undefined)
  const [mode, set] = useState<Source>('스테레오 좌우')
  const [devices, list] = useState<MediaDeviceInfo[]>([]),
    [a, left] = useState(''),
    [b, right] = useState('')
  const [goal, aim] = useState(7),
    [message, info] = useState(''),
    [pair, draw] = useState<Frame[][]>([[], []])
  const result = useRef<HTMLDivElement>(null)
  const [monitor, select] = useState<Monitor>('화음')
  const timing = useRef<RelativeTiming | null>(null)
  const [held, hold] = useState(false)
  const switchTo = (next: Monitor) => {
    timing.current = next === '시차 점검' ? new RelativeTiming() : null
    select(next)
  }
  const active = useRef<AbortController | null>(null),
    [running, start] = useState(false)
  const refresh = async () => {
    const devices = await navigator.mediaDevices?.enumerateDevices()
    list((devices ?? []).filter((d) => d.kind === 'audioinput' && d.deviceId))
  }
  function release() {
    finish.current = undefined
    active.current?.abort()
    active.current = null
  }
  useEffect(() => {
    const devicesChanged = () => void refresh().catch(() => {})
    devicesChanged()
    navigator.mediaDevices?.addEventListener?.('devicechange', devicesChanged)
    window.addEventListener('pagehide', stop)
    return () => {
      release()
      navigator.mediaDevices?.removeEventListener?.('devicechange', devicesChanged)
      window.removeEventListener('pagehide', stop)
    }
  }, [])
  function stop() {
    const publish = finish.current
    release()
    if (publish) {
      save(true)
      void publish()
        .catch(s.error)
        .finally(() => save(false))
      approve([false, false])
    }
    switchTo('화음')
    start(false)
    info(publish ? '' : '입력을 종료했습니다. 소리는 저장하지 않았습니다.')
  }
  async function begin(record = false) {
    if (active.current) return
    s.stop()
    s.toast = ''
    s.emit()
    const ctrl = (active.current = new AbortController()),
      signal = ctrl.signal
    start(true)
    hold(false)
    info('두 입력을 확인하는 중')
    draw([[], []])
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error('브라우저의 마이크 권한과 오디오 입력을 확인하세요.')
      const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
      await ctx.resume()
      const capture = async (id: string, stereo = false) => {
        signal.throwIfAborted()
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: id ? { exact: id } : undefined,
            echoCancellation: false,
            autoGainControl: false,
            noiseSuppression: false,
            channelCount: stereo ? { exact: 2 } : { ideal: 1 },
          },
        })
        const close = () => stream.getTracks().forEach((t) => t.stop())
        if (signal.aborted) {
          close()
          signal.throwIfAborted()
        }
        const track = stream.getAudioTracks()[0]
        track.onended = () => {
          if (!signal.aborted) stop()
        }
        signal.addEventListener('abort', close, { once: true })
        const source = ctx.createMediaStreamSource(stream)
        signal.addEventListener('abort', () => source.disconnect(), { once: true })
        return { source, settings: track.getSettings() }
      }
      const src = await capture(a, mode === '스테레오 좌우')
      await refresh()
      signal.throwIfAborted()
      const taps = [0, 1].map(() => {
        const meter = ctx.createAnalyser()
        meter.fftSize = ctx.sampleRate > 56000 ? 8192 : 4096
        const data = new Float32Array(meter.fftSize)
        const state = new PitchState()
        return { meter, data, state }
      })
      if (mode === '두 장치') {
        const other = await capture(b)
        const one = src.settings,
          two = other.settings
        if ((one.deviceId ?? a) === (two.deviceId ?? b) || (one.groupId && one.groupId === two.groupId))
          throw Error('같은 입력입니다. 다른 장치를 선택하세요.')
        src.source.connect(taps[0].meter)
        other.source.connect(taps[1].meter)
      } else {
        if (src.settings.channelCount !== 2) throw Error('두 채널로 확인된 인터페이스가 필요합니다.')
        const split = ctx.createChannelSplitter(2)
        src.source.connect(split)
        split.connect(taps[0].meter, 0)
        split.connect(taps[1].meter, 1)
      }
      const mute = ctx.createGain()
      mute.gain.value = 0
      mute.connect(ctx.destination)
      taps.forEach((t) => t.meter.connect(mute))
      const warnings: [number, number][] = []
      const drift = new RelativeTiming()
      if (record && onPair && consent.every(Boolean)) {
        const render = twoChannelCapture(
          ctx,
          taps.map((t) => t.meter),
          mute,
          signal,
        )
        finish.current = async () => onPair({ channels: await render(), warnings, alignment: drift.readout })
      }
      const epoch = ctx.currentTime
      const check = new PairCheck(taps[0].data.length, ctx.sampleRate)
      info('측정 중 · 입력별 실시간 추정')
      const tick = window.setInterval(() => {
        // Read both inputs in one audio quantum, before either pitch estimate.
        const now = ctx.currentTime
        taps.forEach(({ meter, data }) => meter.getFloatTimeDomainData(data))
        if (ctx.currentTime !== now) return
        const frames = taps.map(({ data, state }) =>
          frame(data, ctx.sampleRate, data.length / 2, now - epoch, s.prefs.gate, state),
        )
        const comparison = check.inspect(
          taps[0].data,
          taps[1].data,
          s.prefs.gate,
          frames[1].level - frames[0].level,
        )
        if (record) {
          const status = drift.add(now, comparison.lag)
          if (comparison.held || status.unstable || Math.abs(status.change ?? 0) > 10) {
            const t = now - epoch,
              prior = warnings.at(-1)
            if (prior && t - prior[1] < 0.1) prior[1] = t
            else warnings.push([Math.max(0, t - 0.035), t])
          }
        }
        hold(comparison.held)
        if (frames.every((v) => v.peak < -0.5)) timing.current?.add(now, comparison.lag)
        draw((old) => old.map((row, i) => [...row.slice(-119), frames[i]]))
      }, poll)
      signal.addEventListener(
        'abort',
        () => {
          window.clearInterval(tick)
          mute.disconnect()
          taps.forEach((t) => t.meter.disconnect())
        },
        { once: true },
      )
    } catch (e) {
      if (!signal.aborted) {
        stop()
        info(
          e instanceof DOMException
            ? '두 채널을 열지 못했습니다. 마이크 권한과 입력 방식을 확인하세요.'
            : (e as Error).message,
        )
      }
    }
  }
  const rows = pair.map((x) => x.at(-1))
  const second = rows[1],
    first = rows[0]
  const ready = !!first
  useEffect(() => {
    if (!running || !ready || !result.current) return
    const controls = result.current.parentElement?.querySelector('.duo-head')
    const align = () => controls?.scrollIntoView({ block: 'start' })
    align()
    window.addEventListener('resize', align)
    return () => window.removeEventListener('resize', align)
  }, [running, ready])
  const interval = !held && voiced(first) && voiced(second) ? 12 * Math.log2(second.hz / first.hz) : undefined
  const error = interval == null ? undefined : Math.round(100 * (interval - goal))
  return (
    <Box
      locked={running}
      title={ui('두 사람의 실시간 화음')}
      detail={ui(
        '좌우에 한 사람씩 연결한 인터페이스 또는 별도 입력 두 개를 사용하세요. 한 마이크의 혼합음은 복습에서 분석합니다.',
      )}
    >
      {!running && (
        <>
          <Pick
            title={ui('동시 입력')}
            value={mode}
            set={(v) => {
              set(v as Source)
              if (v === '두 장치' && a === 'default') left('')
            }}
            items={['스테레오 좌우', '두 장치']}
          />
          <div className="fields">
            {[a, ...(mode === '두 장치' ? [b] : [])].map((v, i) => (
              <label key={i}>
                {ui('입력')} {i + 1}
                <select
                  aria-label={ui('입력') + ' ' + (i + 1)}
                  value={v}
                  onChange={(e) => (i ? right : left)(e.target.value)}
                >
                  <option value="">{mode === '두 장치' ? ui('선택') : ui('기본 입력')}</option>
                  {v && !devices.some((d) => d.deviceId === v) && (
                    <option value={v}>{ui('연결되지 않은 마이크')}</option>
                  )}
                  {devices.map((d, j) => (
                    <option value={d.deviceId} key={d.deviceId}>
                      {d.label || ui('장치') + ' ' + (j + 1)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            onClick={async () => {
              try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
                stream.getTracks().forEach((t) => t.stop())
                await refresh()
              } catch {
                info('장치 접근 권한을 확인하세요.')
              }
            }}
          >
            {ui('오디오 장치 확인')}
          </button>
        </>
      )}
      {onPair && !running && (
        <>
          {consent.map((v, i) => (
            <label key={i} className="coach-check">
              <input
                type="checkbox"
                checked={v}
                onChange={(e) => approve(consent.map((x, j) => (i === j ? e.target.checked : x)))}
              />
              {i + 1} ·{' '}
              {tr(
                '분리 음성 녹음과 기기 보관에 동의',
                'Consent to separate recording and local storage',
                '個別録音と端末保存に同意',
              )}
            </label>
          ))}
          <button
            disabled={saving || !consent.every(Boolean) || (mode === '두 장치' && (!a || !b || a === b))}
            onClick={() => void begin(true)}
          >
            ● {tr('두 입력 따로 녹음', 'Record separate channels', '2入力を別録音')}
          </button>
        </>
      )}
      <div className={running ? 'duo-head' : 'tools'}>
        <Num title={ui('둘째 성부 간격 (반음)')} min={-24} max={24} value={goal} set={aim} />
        {running ? (
          <button className="primary" onClick={stop}>
            {finish.current ? ui('녹음 중지') : ui('화음 측정 중지')}
          </button>
        ) : (
          <button disabled={mode === '두 장치' && (!a || !b || a === b)} onClick={() => void begin()}>
            {ui('저장 없이 두 성부 듣기')}
          </button>
        )}
      </div>
      <p role="status">{term(message)}</p>
      {first && second && (
        <div ref={result} className="duo-monitor">
          {running && (
            <div className="duo-controls">
              {(['화음', '분리 점검', '시차 점검'] as const).map((m) => (
                <button key={m} aria-pressed={monitor === m} onClick={() => switchTo(m)}>
                  {term(m)}
                </button>
              ))}
            </div>
          )}
          <div className="duo-values">
            {[first, second].map((v, i) => (
              <div key={i}>
                <small>
                  {ui('성부')} {i + 1}
                  <span>
                    {v.peak >= -0.5
                      ? ui('과부하')
                      : v.level < -90
                        ? ui('무음')
                        : Math.round(v.level) + ' dBFS'}
                  </span>
                </small>
                <strong>{voiced(v) ? keyLabel(midi(v.hz, s.prefs.a4), s.coach.naming) : '–'}</strong>
                {voiced(v) && <span>{v.hz.toFixed(1)} Hz</span>}
                <div aria-hidden="true">
                  <i style={{ width: clamp((100 * (v.level + 70)) / 70, 0, 100) + '%' }} />
                </div>
              </div>
            ))}
          </div>
          {monitor === '분리 점검' ? (
            <Separation pair={pair} gate={s.prefs.gate} />
          ) : monitor === '시차 점검' ? (
            <Timing alignment={timing.current!.readout} />
          ) : (
            <>
              <div className="duo-delta" data-hold={held}>
                {held ? (
                  <strong>{ui('간격 보류 · 두 입력의 파형이 매우 비슷합니다')}</strong>
                ) : interval != null && error != null ? (
                  <>
                    <span>
                      {(Math.round(interval * 100) / 100).toFixed(2)} {ui('반음')}
                    </span>
                    <strong>
                      {ui('목표 대비')} {signed(error)} ct
                    </strong>
                  </>
                ) : (
                  ui('두 음이 함께 들릴 때 간격을 표시합니다.')
                )}
              </div>
              {held ? (
                <small>{ui('같은 소리가 겹쳤을 수 있어요. 분리 점검에서 한 사람씩 불러 보세요.')}</small>
              ) : (
                <div className="duo-tuning" aria-hidden="true">
                  <span>−50</span>
                  <div>{error != null && <i style={{ left: 50 + clamp(error, -50, 50) + '%' }} />}</div>
                  <span>+50 ct</span>
                </div>
              )}
              <Plot
                cadence={poll / 1000}
                data={pair.map((r, i) => [ui('성부') + ' ' + (i + 1), r])}
                range={[Math.max(0, first.t - 4.2), first.t + 0.01]}
              />
            </>
          )}
        </div>
      )}
    </Box>
  )
}
