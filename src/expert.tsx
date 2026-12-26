import { desktopModels } from './audio/desktop.ts'
import { supportedLines } from './audio/stars.ts'
import { ui, format, term } from './i18n/index.ts'
import { VowelMap } from './coach/VowelMap.tsx'
import { Region } from './coach/Region.tsx'
import { useEffect, useMemo, useState, useRef, type ReactNode } from 'react'
import { tr } from './coach/tools/catalog.ts'
import {
  AudioLines,
  SlidersHorizontal,
  ScanLine,
  Headphones,
  Play,
  Square,
  X,
  BookMarked,
  Trash2,
  AudioWaveform,
  TableProperties,
  ChartNoAxesColumn,
  ChartScatter,
  BrainCircuit,
} from 'lucide-react'
import { type Studio } from './studio'
import {
  guideMethods,
  type Frame,
  SR,
  at,
  seconds,
  clamp,
  features,
  fullLabel,
  techniques,
  describe,
} from './audio/core.ts'
import { copyAnalysisWindow, type Acoustics } from './audio/acoustics.ts'
import { Monitor, useCanvas, canvas2d, Zoom } from './graphs'
import { guideColor, priorColor, voiceColor } from './charts/pitch.ts'
import { SignalTracks, WaveScale } from './signals.tsx'
import { colors, palettes, position, frequency, spectrumSettings, type Config } from './charts/spectral.ts'
function Spectrum({ cfg, a, b, previous }: { cfg: Config; a?: Acoustics; b?: Acoustics; previous: boolean }) {
  const ref = useCanvas(
    (el) => {
      const { ctx: c, w, h } = canvas2d(el)
      // The collapsed summary and expanded plot share the same FFT bins.
      // ResizeObserver redraws the axes when the native disclosure opens.
      const compact = h < 90
      const left = compact ? 1 : 30
      const right = compact ? 1 : 10
      const height = compact ? h : h - 22
      const x = (hz: number) => left + position(hz, cfg) * (w - left - right)
      c.font = '10px sans-serif'
      c.textAlign = 'left'
      for (let i = 0; i <= 4; i++) {
        const y = (height * i) / 4
        if (compact) {
          c.fillStyle = '#ffffff20'
          c.fillRect(0, y, w, 1)
          continue
        }
        c.fillStyle = '#334145'
        c.fillRect(29, y, w - 30, 1)
        c.fillStyle = '#a6b6ba'
        c.fillText(String(-i * 25), 0, y + 9)
      }
      for (let i = 0; !compact && i < 6; i++) {
        const f = frequency(i / 6, cfg)
        c.fillText(String(Math.round(f)), x(f), h - 3)
      }
      if (compact && !a && !b) {
        c.fillStyle = '#c4c4da'
        c.textAlign = 'center'
        c.fillText(cfg.min + '–' + cfg.max + ' Hz', w / 2, h / 2 + 3, w - 2)
      }
      for (const [item, color] of [
        [a, previous ? priorColor : guideColor],
        [b, voiceColor],
      ] as const) {
        if (!item) continue
        c.beginPath()
        c.lineWidth = compact ? 1 : 1.6
        c.setLineDash(item === a ? [5, 3] : [])
        c.strokeStyle = color
        for (
          let j = Math.max(1, Math.ceil((cfg.min * cfg.n) / SR));
          j < Math.min(item.bins.length, (cfg.max * cfg.n) / SR);
          j++
        )
          c.lineTo(x((j * SR) / cfg.n), clamp(-(item.bins[j] + cfg.boost) / 100, 0, 1) * height)
        c.stroke()
        if (compact) continue
        c.fillStyle = color
        // Keep adjacent formant labels legible even on a logarithmic phone axis.
        let rightEdge = left
        item.formants.forEach((f, i) => {
          if (f > cfg.min && f < cfg.max) {
            const label = 'F' + (i + 1)
            const x0 = x(f)
            const width = c.measureText(label).width
            const start = clamp(x0 - width / 2, left, w - width)
            if (start < rightEdge) return
            c.fillText(label, start, item === a ? 12 : 25)
            rightEdge = start + width + 2
          }
        })
      }
    },
    [a, b, cfg, previous],
  )
  return <canvas className="spectrum" ref={ref} aria-label={ui('보컬 주파수 스펙트럼')} />
}
const pc = (x?: number) => (x == null ? '—' : Math.round(x * 100) + '%')
function Evidence({ s, f, frames, name }: { s: Studio; f?: Frame; frames?: Frame[]; name: string }) {
  const ai = f?.ai
  const recent = s.liveOn && name === '수강생'
  // Keep optional rows (and an open disclosure) mounted through gaps in
  // the analysis. A completed analysis can update the same array in place.
  const models = useMemo(
    () => ({
      stars: frames?.some((frame) => frame.stars != null),
      gt: frames?.some((frame) => frame.ai?.gt),
    }),
    [frames, recent, !!s.stage],
  )
  const guidePitch = name === '가이드' ? s.song.guide?.pitch : undefined
  const neural =
    recent && f
      ? s.song.student?.frames
          .slice(-32)
          .reverse()
          .find((x) => x.confidence != null && f.t - x.t < 0.5)
      : f
  return (
    <div className="evidence">
      <h3>
        {term(name)} <b>{fullLabel(f, s.shown, term)}</b>
      </h3>
      {guidePitch?.method && (
        <small>
          {guidePitch.refined ? ui('동일 반주 정제 후 · SwiftF0') : term(guideMethods[guidePitch.method])}
        </small>
      )}
      <p>{describe(f, s.shown, term)}</p>
      {models.stars && (
        <small>
          STARS · {term('비브라토')} {pc(f?.stars)}
        </small>
      )}
      {(models.gt || ai?.gt) && (
        <details>
          <summary>{ui('GTSinger · 연구용 추정')}</summary>
          <p>
            {ui(
              '세 가수의 일부 자료로 학습해 다른 목소리에서는 오차가 큽니다. 자동 판정에는 반영하지 않습니다.',
            )}
          </p>
          {['혼성', '가성', '브레시', '인두 발성', '글리산도', '비브라토'].map((key, i) => (
            <div key={key}>
              {term(key)} {pc(ai?.gt?.[i])}
            </div>
          ))}
        </details>
      )}
      {(
        [
          [
            guidePitch
              ? guidePitch.method === 'rmvpe' || guidePitch.method === 'fcpe'
                ? '피치 검출 점수'
                : guidePitch.method === 'split' || guidePitch.method === 'mftfa' || !guidePitch.frameRate
                  ? '원곡 보컬 검출 점수'
                  : '가이드 음정 신뢰도'
              : recent
                ? '최근 SwiftF0 신뢰도'
                : 'SwiftF0 유성 신뢰도',
            neural?.confidence,
          ],
          ['피치 주기성', f?.clarity],
          ['클린 AI', ai ? 1 - ai.rough : undefined],
          ['언클린 AI', ai?.rough],
          ['벨팅 AI', ai?.belt],
          ['벨팅 보조', ai?.timbre?.belt],
          ['브레시 AI', ai?.breathy],
          ['브레시 보조', ai?.timbre?.breathy],
          ['1–2 kHz 비중', f?.midBand],
          ['2–4 kHz 비중', f?.ring],
          ['4–8 kHz 비중', f?.air],
        ] as const
      ).map(([name, num]) => (
        <div className="metric" key={name}>
          <span>{term(name)}</span>
          <i>
            <b style={{ width: pc(num ?? 0) }} />
          </i>
          <strong>{pc(num)}</strong>
        </div>
      ))}
      <p>
        {ui('중심 주파수')} {f?.center ? Math.round(f.center) + ' Hz' : '—'} {ui('· 모음 추정')}
        {' '}
        {ai?.vowel ?? '—'} {ui('· 밝기')}
        {' '}
        {pc(ai?.bright)} {ui('· 기식성')}
        {' '}
        {pc(ai?.breath)}
      </p>
    </div>
  )
}
function Values({
  a,
  b,
  previous,
  demo,
}: {
  a?: Acoustics
  b?: Acoustics
  previous: boolean
  demo: boolean
}) {
  const v = (n?: number | null) => (n != null && Number.isFinite(n) ? n.toFixed(1) : '—')
  const list = (key: string, fn: (a: Acoustics) => string) => (
    <tr key={key}>
      <th>{term(key)}</th>
      <td>{a ? fn(a) : '—'}</td>
      <td>{b ? fn(b) : '—'}</td>
    </tr>
  )
  return (
    <table className="values">
      <thead>
        <tr>
          <th>{ui('분석 지표')}</th>
          <th>{previous ? ui('이전 녹음') : ui('가이드')}</th>
          <th>{demo ? ui('예시') : ui('수강생')}</th>
        </tr>
      </thead>
      <tbody>
        {list('기준 F0 · Hz', (x) => v(x.f0 || null))}
        {list('HNR · dB', (x) => v(x.hnr))}
        {list('CPP · dB', (x) => v(x.cpp))}
        {list('CPPS · dB', (x) => v(x.cpps))}
        {list('틸트 · dB/oct', (x) => v(x.tilt))}
        {list('H1−H2 · dB', (x) => v(x.harmonics[0] - x.harmonics[1]))}
        {[0, 1, 2, 3, 4].map((i) => list('F' + (i + 1) + ' · Hz', (x) => String(x.formants[i] ?? '—')))}
        {[2, 3, 4].map((k, i) => list('F0/' + k + ' · dB', (x) => v(x.subs[i])))}
      </tbody>
    </table>
  )
}
function ConfigPanel({
  cfg,
  update,
  children,
}: {
  cfg: Config
  update: (c: Partial<Config>) => void
  children: ReactNode
}) {
  return (
    <div className="config" role="group" aria-label={ui('스펙트로그램 표시 설정')}>
      <label>
        {ui('FFT 크기')}
        <select value={cfg.n} onChange={(e) => update({ n: +e.target.value })}>
          {[512, 1024, 2048, 4096, 8192, 16384].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label>
        {ui('하한 Hz')}
        <input
          type="number"
          min={0}
          max={cfg.max - 1}
          value={cfg.min}
          onChange={(e) => update({ min: clamp(+e.target.value, 0, cfg.max - 1) })}
        />
      </label>
      <label>
        {ui('상한 Hz')}
        <input
          type="number"
          min={cfg.min + 1}
          max={22050}
          key={cfg.max}
          defaultValue={cfg.max}
          onBlur={(e) => update({ max: clamp(+e.target.value, Math.max(2, cfg.min + 1), 22050) })}
        />
      </label>
      <label>
        {ui('주파수 축')}
        <select value={+cfg.log} onChange={(e) => update({ log: !!+e.target.value })}>
          <option value={1}>{ui('로그')}</option>
          <option value={0}>{ui('선형')}</option>
        </select>
      </label>
      <label>
        {ui('색상')}
        <select
          value={cfg.palette}
          onChange={(e) => update({ palette: e.target.value as Config['palette'] })}
        >
          {Object.keys(palettes).map((k) => (
            <option key={k} value={k}>
              {term(k)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ui('기준 F0 · Hz')}
        <input
          type="number"
          step={0.1}
          min="0"
          max="2094"
          placeholder={ui('자동')}
          value={cfg.f0 || ''}
          onChange={(e) => update({ f0: clamp(+e.target.value, 0, 2094) })}
        />
      </label>
      <label className="wide">
        <span>{ui('감도')}</span>
        <b>{cfg.boost} dB</b>
        <input
          type="range"
          min="-30"
          max="40"
          value={cfg.boost}
          onChange={(e) => update({ boost: +e.target.value })}
        />
      </label>
      <label className="wide">
        <span>{ui('표시 범위')}</span>
        <b>{cfg.range} dB</b>
        <input
          type="range"
          min="25"
          max="125"
          value={cfg.range}
          onChange={(e) => update({ range: +e.target.value })}
        />
      </label>
      <div className="spectral-key wide" aria-hidden="true">
        <span>{-cfg.range - cfg.boost} dB</span>
        <i
          style={{ backgroundImage: 'linear-gradient(90deg, #' + palettes[cfg.palette].join(', #') + ')' }}
        />
        <span>{-cfg.boost} dB</span>
      </div>
      <div className="wide stack">
        <label>
          <input
            type="checkbox"
            checked={cfg.partials}
            onChange={() => update({ partials: !cfg.partials })}
          />
          {ui('배음 H1–H8')}
        </label>
        <label>
          <input type="checkbox" checked={cfg.sub} onChange={() => update({ sub: !cfg.sub })} />
          {ui('서브하모닉스')}
        </label>
        {children}
      </div>
    </div>
  )
}
function AnalysisIndex() {
  const sections = [
    ['signals', AudioWaveform, tr('파형', 'Waves', '波形'), ''],
    ['metrics', TableProperties, tr('수치', 'Values', '数値')],
    ['harmonics', ChartNoAxesColumn, tr('배음', 'Partials', '倍音')],
    ['region', ScanLine, tr('구간 분석', 'Region', '区間'), tr('구간', 'Region', '区間')],
    ['vowels', ChartScatter, tr('모음', 'Vowels', '母音')],
    ['evidence', BrainCircuit, tr('AI 판정', 'AI', 'AI判定'), 'AI'],
  ] as const
  return (
    <div
      role="group"
      className="lab-index"
      aria-label={tr('음향 분석 바로가기', 'Jump to analysis', '音響分析に移動')}
    >
      {sections.map(([id, Icon, name, short = name]) => (
        <button
          key={id}
          aria-label={name}
          title={name}
          aria-controls={'lab-' + id}
          onClick={() => {
            const target = document.getElementById('lab-' + id)
            if (!target) return
            if (target instanceof HTMLDetailsElement) target.open = true
            const label = target.querySelector<HTMLElement>(':scope > summary') ?? target
            label.focus({ preventScroll: true })
            target.scrollIntoView({
              block: 'start',
              behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
            })
          }}
        >
          <Icon aria-hidden="true" />
          {short && <span>{short}</span>}
        </button>
      ))}
    </div>
  )
}
export function Expert({ s }: { s: Studio }) {
  const live = s.liveOn ? s.live : undefined
  useEffect(() => live?.watchTempo(), [live])
  const [stars, offer] = useState(false)
  const { guide, lyrics } = s.song
  useEffect(() => {
    offer(false)
    if (!guide || lyrics?.language !== 'multi' || !supportedLines(guide, lyrics.cues).length) return
    const controller = new AbortController()
    void desktopModels(controller.signal)
      .then((models) => {
        if (!controller.signal.aborted) offer(models.has('stars'))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [guide, lyrics])
  const [cfg, change] = useState<Config>(spectrumSettings)
  const [config, show] = useState(false),
    [name, rename] = useState('트왱')
  const [measured, set] = useState<{ results: Acoustics[]; time: number }>()
  const values = measured?.results ?? []
  const revision = useRef(0)
  const [error, fail] = useState('')
  const pending = useRef<{ message: object; transfer: ArrayBuffer[] } | null>(null),
    ready = useRef(true),
    engine = useRef<Worker | null>(null),
    last = useRef(0)
  const a = s.comparison ?? s.song.guide,
    b = s.song.student
  const fa = at(a?.frames, s.time),
    fb = s.student
  useEffect(() => {
    const worker = (engine.current = new Worker(new URL('./audio/expert.worker.ts', import.meta.url), {
      type: 'module',
    }))
    worker.onmessage = ({ data }) => {
      ready.current = true
      if (data.error) fail(data.error)
      else if (data.revision === revision.current) set(data)
      if (pending.current && !data.error) {
        ready.current = false
        worker.postMessage(pending.current.message, pending.current.transfer)
        pending.current = null
      }
    }
    worker.onerror = (e) => fail(e.message)
    return () => worker.terminate()
  }, [])
  useEffect(() => {
    revision.current++
    pending.current = null
    last.current = 0
    set(undefined)
  }, [a, b, b?.frames, cfg.n, cfg.f0, s.mode, s.mode ? null : s.time])
  useEffect(() => {
    if (error || !engine.current || (s.mode && performance.now() - last.current < 105)) return
    last.current = performance.now()
    // Live analysis needs a full 200 ms voice window and the selected FFT window.
    const time = s.liveOn && fb ? Math.max(b?.start ?? 0, fb.t - Math.max(0.1, cfg.n / (2 * SR))) : s.time
    const transfer: ArrayBuffer[] = []
    const parts = [a, b].map((track) => {
      const point = at(track?.frames, time)
      if (!track || !point || point.level <= s.prefs.gate) return null
      const wave = copyAnalysisWindow(track.samples, (point.t - track.start) * SR, cfg.n)
      transfer.push(wave.buffer)
      return { wave, hz: cfg.f0 || point.hz }
    })
    const message = { parts, n: cfg.n, time, revision: revision.current }
    if (!ready.current) {
      pending.current = { message, transfer }
      return
    }
    ready.current = false
    engine.current.postMessage(message, transfer)
  }, [s.time, cfg.n, cfg.f0, s.mode, a, b, b?.frames, error, s.prefs.gate])
  const update = (c: Partial<Config>) => {
    const next = { ...cfg, ...c }
    change(next)
    localStorage.setItem('expert', JSON.stringify(next))
  }
  const calibrate = () => {
    const x = fb ?? fa
    if (!x || !x.ai) {
      s.notify('음색 AI가 분석한 실제 발성 구간을 선택하세요.')
      return
    }
    s.setExamples([...s.shown, { label: name, features: features(x) }])
    s.notify('현재 수강생의 음색 예시에 추가했습니다.')
  }
  return (
    <section className="lab" data-previous={!!s.comparison} aria-label={ui('음향 분석실')}>
      {stars && !s.liveOn && !s.comparison && (
        <button className="mini" onClick={() => void s.analyzeVibrato()}>
          {ui('STARS · 가사와 비브라토 분석')}
        </button>
      )}
      {s.liveOn && <Monitor s={s} />}
      {s.liveOn && s.live?.bpm && <small>Beat This! Live · ≈ {s.live.bpm} BPM</small>}
      {s.hasAudio && !s.focus && !s.liveOn && <AnalysisIndex />}
      <div className="chart-head row" id="lab-signals" tabIndex={-1}>
        <h2 title={ui('스펙트로그램 · 파형')} aria-label={ui('스펙트로그램 · 파형')}>
          <AudioWaveform />
          <span>
            {cfg.min}–{cfg.max} Hz
          </span>
        </h2>
        <button
          aria-label={ui('FFT 설정')}
          title={ui('FFT 설정')}
          className={'mini ' + (config ? 'active' : '')}
          aria-expanded={config}
          aria-controls={config ? 'fft-controls' : undefined}
          onClick={(e) => {
            show(!config)
            // A phone has one column. Make room for both tracks when the
            // controls open, without moving the live monitor during a take.
            const main = e.currentTarget.closest('main')
            const row = e.currentTarget.parentElement
            if (s.liveOn || !main || !row || !matchMedia('(max-width:980px)').matches) return
            const top = main.scrollTop + row.getBoundingClientRect().top - main.getBoundingClientRect().top
            main.scrollTo({
              top: config ? 0 : top,
              behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
            })
          }}
        >
          <SlidersHorizontal />
          FFT {cfg.n}
        </button>
        <WaveScale s={s} />
        <Zoom s={s} />
      </div>
      <div className="spectrum-work">
        {config && (
          <div className="fft-controls" id="fft-controls">
            <ConfigPanel cfg={cfg} update={update}>
              {s.current && (
                <button
                  className="mini save-config"
                  aria-label={ui('이 범위의 분석 조건 기록')}
                  title={ui('이 범위의 분석 조건 기록')}
                  onClick={() => {
                    const p = s.current!.conditions
                    const text = [
                      cfg.n + ' FFT · ' + cfg.min + '–' + cfg.max + ' Hz',
                      ui(cfg.log ? '로그' : '선형'),
                      ui('표시') + ' ' + cfg.range + ' dB',
                      p
                        ? format('{} Hz · 감지 {} dBFS · 지연 {} ms', p.a4, p.gate, p.latency)
                        : ui('입력 조건 미상'),
                      s.coach.comparisonName || ui('가이드'),
                      seconds(s.time, true),
                    ].join(' / ')
                    if (
                      s.coach.update({
                        comments: [
                          {
                            id: crypto.randomUUID(),
                            take: s.current!.id,
                            range: s.coach.range,
                            author: '분석 조건',
                            text,
                          },
                          ...s.coach.book.comments,
                        ],
                      })
                    )
                      s.notify('복습의 구간 피드백에 분석 조건을 남겼습니다.')
                  }}
                >
                  <BookMarked />
                  <span>{ui('이 범위의 분석 조건 기록')}</span>
                  <span>{tr('조건 기록', 'Save settings', '条件を記録')}</span>
                </button>
              )}
            </ConfigPanel>
          </div>
        )}
        <div className="auditions row" role="group" aria-label={ui('트랙별 듣기')}>
          <Headphones />
          {(
            [
              ['original', '분리 전', s.song.separated],
              ['reference', s.comparison ? '이전 녹음' : '가이드', a],
              ['student', s.demo ? '예시 보컬' : '수강생', b],
              ['bed', '반주', s.song.backing],
            ] as const
          ).map(([id, name, enabled]) =>
            enabled ? (
              <button
                key={id}
                aria-label={format(s.audition === id ? '{} 정지' : '{} 듣기', term(name))}
                title={format(s.audition === id ? '{} 정지' : '{} 듣기', term(name))}
                data-track={id}
                className={'mini ' + (s.audition === id ? 'active' : '')}
                disabled={s.liveOn || s.waiting}
                aria-pressed={s.audition === id}
                onClick={() => s.auditionTrack(id)}
              >
                {s.audition === id ? <Square /> : <Play />}
                {term(name)}
              </button>
            ) : null,
          )}
          {s.comparison && (
            <button
              className="mini"
              onClick={() => {
                s.stop()
                s.comparison = undefined
                s.emit()
              }}
            >
              {ui('가이드로 복귀')}
              <X />
            </button>
          )}
          <small className="listen-hint">
            {s.liveOn
              ? ui('실시간 피치는 먼저 표시하고 SwiftF0 분석이 끝난 구간부터 보정합니다.')
              : s.activeLoop
                ? ui('같은 구간을 처음부터 비교합니다.')
                : ui('그래프를 드래그하면 같은 구간을 반복해 들을 수 있어요.')}
          </small>
        </div>
        <div className="lab-grid">
          <div className="field">
            <SignalTracks s={s} cfg={cfg} detailed />
            <div className="strip-key row">
              {techniques.map((label, i) => (
                <span key={label}>
                  <i style={{ background: colors[i] }} />
                  {term(label)}
                </span>
              ))}
            </div>
            <div className="row spectral-caption">
              <span>
                {cfg.n} FFT · {(SR / cfg.n).toFixed(1)} Hz/bin
              </span>
              <span>{ui('실선　배음')}</span>
              <span>{ui('점선　분수배')}</span>
            </div>
          </div>
          <div className="readout" id="lab-metrics" tabIndex={-1}>
            <div className="row spread">
              <h3>
                <AudioLines />
                {ui('음향 분석')}
              </h3>
              <small>{measured ? seconds(measured.time, true) : ui('계산 중…')}</small>
            </div>
            {error ? (
              <p role="alert">
                {ui('분석 엔진 오류 ·')} {term(error)}
              </p>
            ) : (
              <Values a={values[0]} b={values[1]} previous={!!s.comparison} demo={s.demo} />
            )}
          </div>
        </div>
      </div>
      <details className="more frequency" id="lab-harmonics">
        <summary aria-label={ui('주파수 스펙트럼과 배음 레벨')}>
          <span>{ui('주파수 스펙트럼과 배음 레벨')}</span>
          <span className="row spread">
            <span className="violet">┄　{s.comparison ? ui('이전 녹음') : ui('가이드')}</span>
            <small>dBFS · Hz</small>
            <span className="teal">━　{s.demo ? ui('예시 보컬') : ui('수강생')}</span>
          </span>
          <Spectrum cfg={cfg} a={values[0]} b={values[1]} previous={!!s.comparison} />
        </summary>
        <div className="partials">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i}>
              <b>H{i + 1}</b>
              {values.map((v, k) => (
                <span key={k} className={k ? 'teal' : 'violet'}>
                  {v?.harmonics[i]?.toFixed(1) ?? '—'}
                </span>
              ))}
            </div>
          ))}
        </div>
      </details>
      <Region s={s} n={cfg.n} />
      <VowelMap s={s} />
      <details open={!!b && !s.demo} className="more" id="lab-evidence">
        <summary>{ui('AI 판정 근거와 신뢰도')}</summary>
        <div className="two">
          <Evidence s={s} f={fa} frames={a?.frames} name={s.comparison ? '이전 녹음' : '가이드'} />
          <Evidence s={s} f={fb} frames={b?.frames} name={s.demo ? '예시 보컬' : '수강생'} />
        </div>
        {b && !s.demo && !s.liveOn && (
          <div className="row rerun">
            <button className="mini" onClick={() => s.reanalyze()}>
              {ui('녹음 정밀 재분석')}
            </button>
            <small>
              {ui(
                '현재 입력 기준으로 녹음의 첫 부분과 끝을 포함해 16 ms마다 피치를 다시 계산합니다. 저장한 녹음의 분석값도 갱신됩니다.',
              )}
            </small>
          </div>
        )}
        {s.demo && (
          <p>{ui('예시는 합성음입니다. 직접 녹음하거나 파일을 열면 학습 모델 점수를 볼 수 있습니다.')}</p>
        )}
        <p>
          {ui(
            '한 목소리에서 트왱과 벨팅처럼 함께 들리는 특징을 모두 표시합니다. 클린과 언클린은 둘 중 하나만 표시합니다. 왜곡 점수가 70%를 넘고 주기성이 88% 미만이면 언클린으로 봅니다. 왜곡 점수가 95%를 넘으면 주기성 기준을 96% 미만으로 넓힙니다.',
          )}
        </p>
        <p>
          {ui(
            '트왱은 대역별 에너지와 주기성, 밝기, 기식성을 함께 봅니다. 세 공명 주파수를 안정적으로 구할 수 있으면 공명 간격과 각 대역의 에너지도 확인합니다. 벨팅과 브레시는 기본 모델과 두 특징을 각각 평가하는 보조 모델의 점수를 참고합니다. 점수는 해당 음색과의 유사도를 나타냅니다. 비브라토는 음높이가 규칙적으로 오르내리는 속도로 측정합니다.',
          )}
        </p>
        <div className="row calibrate">
          <BookMarked />
          <strong>{ui('맞춤 음색 예시')}</strong>
          <select aria-label={ui('추가할 음색')} value={name} onChange={(e) => rename(e.target.value)}>
            {techniques.map((t) => (
              <option key={t} value={t}>
                {term(t)}
              </option>
            ))}
          </select>
          <button className="mini" onClick={calibrate}>
            {ui('현재 발성 추가')}
          </button>
        </div>
        <p>
          {ui(
            '실제 음성에서 두 종류 이상 저장하면 가장 가까운 음색이 뚜렷할 때 해당 이름에 ‘맞춤’이 붙습니다. 다른 특징도 함께 표시합니다. 현재 프로필에만 적용됩니다.',
          )}
        </p>
        <div className="row tags">
          {s.shown.map((e, i) => (
            <button className="mini" key={i} onClick={() => s.setExamples(s.shown.filter((_, j) => i !== j))}>
              {term(e.label)} <Trash2 />
            </button>
          ))}
        </div>
      </details>
      <details className="more">
        <summary>{ui('분석 방법과 해석')}</summary>
        <p>
          {ui(
            '파형의 바깥쪽은 표본의 최솟값과 최댓값, 안쪽은 실효값(RMS) 범위입니다. 빨간 끝은 최대 진폭에 도달한 표본입니다. 파형의 세로축은 두 트랙에 같은 배율을 적용합니다. 넓은 화면의 작은 파형은 재생선이나 마우스 직전 12 ms를 함께 확대한 모습입니다.',
          )}
        </p>
        <p>
          {ui(
            '스펙트로그램 아래 색 띠는 위에서부터 클린 또는 언클린, 트왱, 브레시, 벨팅, 비브라토 순서입니다. 같은 위치에 색이 여러 줄이면 그 특징이 함께 검출된 구간입니다. 색이 없으면 무음이거나 판정이 불확실합니다.',
          )}
        </p>
        <p>
          {ui('같은 색상·감도·주파수 축을 두 트랙에 사용합니다. 재생 위치 전후 100 ms 구간에서')}{' '}
          {(values[0] ?? values[1])?.engine ?? ui('분석 엔진')}
          {ui(
            '의 Burg 포먼트(상한 5,500 Hz), 교차상관 HNR, 시간·퀘프런시 평활화를 끈 CPP를 계산합니다. 무성음과 고음에서 포먼트 추정은 불안정합니다.',
          )}
        </p>
        <p>
          {ui(
            '틸트는 125 Hz부터 약 5 kHz까지 ⅓옥타브별 평균 파워의 기울기입니다. 배음과 분수배의 값은 해당 주파수 근방의 피크입니다. 점선은 예상 위치이며 성분의 존재를 보장하지 않습니다. 기본음의 배수 오류가 의심되면 기준 F0를 지정하고 FFT 크기를 키워 확인하세요.',
          )}
        </p>
      </details>
    </section>
  )
}
