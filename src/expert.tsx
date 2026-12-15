import { VowelMap } from './coach/VowelMap.tsx'
import { Region } from './coach/Region.tsx'
import { useEffect, useState, useRef, useMemo } from 'react'
import { AudioLines, SlidersHorizontal, ScanLine, Headphones, X, BookMarked, Trash2 } from 'lucide-react'
import { type Studio } from './studio'
import {
  guideMethods,
  type Frame,
  type Track,
  SR,
  at,
  seconds,
  clamp,
  features,
  label,
  fullLabel,
  techniques,
  describe,
} from './audio/core.ts'
import { spectrum } from './audio/fft.ts'
import type { Acoustics } from './audio/acoustics.ts'
import { Monitor, pointer, useCanvas, canvas2d, Zoom } from './graphs'
import { drawLyrics, LyricBar } from './lyrics'
const palettes = {
  선셋: ['080e24', '241a51', '6e267c', 'c34268', 'f77f4a', 'ffd578', 'ffffec'],
  오션: ['08121e', '0c2e49', '115981', '039aa2', '30dfb1', 'c8ffbb', 'fffbdb'],
  흑백: ['ffffff', 'cccccc', '969696', '555555', '222222', '000000'],
}
export const initial = {
  n: 4096,
  min: 40,
  max: 6000,
  log: true,
  palette: '선셋' as keyof typeof palettes,
  range: 85,
  boost: 0,
  partials: true,
  sub: true,
  f0: 0,
}
type Config = typeof initial
function palette(name: keyof typeof palettes) {
  const colors = palettes[name].map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  return Array.from({ length: 256 }, (_, i) => {
    const p = (i / 255) * (colors.length - 1),
      a = Math.floor(p),
      b = Math.ceil(p)
    return colors[a].map((v, j) => v + (colors[b][j] - v) * (p - a))
  })
}
function position(f: number, c: Config) {
  return c.log
    ? Math.log(Math.max(f, 1) / Math.max(1, c.min)) / Math.log(c.max / Math.max(1, c.min))
    : (f - c.min) / (c.max - c.min)
}
function frequency(frac: number, c: Config) {
  const low = Math.max(1, c.min)
  return c.log ? low * (c.max / low) ** frac : c.min + (c.max - c.min) * frac
}
function spectrogram(
  track: Track,
  cfg: Config,
  available: number,
  start: number,
  end: number,
  height: number,
  width: number,
  cache: Map<number, Uint8ClampedArray>,
) {
  const img = new ImageData(width, height)
  const colors = palette(cfg.palette)
  const hop = Math.max(16, Math.round(((end - start) * SR) / width))
  const ys = Array.from({ length: height }, (_, i) =>
    clamp(Math.round((frequency(1 - i / (height - 1), cfg) * cfg.n) / SR), 1, cfg.n / 2 - 1),
  )
  if (cache.size > width * 3) cache.clear()
  for (let x = 0; x < width; x++) {
    const mid = Math.round(((start + ((end - start) * x) / width - track.start) * SR) / hop) * hop
    if (mid < 0 || mid > available) continue
    let column = cache.get(mid)
    if (!column) {
      const bins = spectrum(track.samples, mid, cfg.n)
      column = new Uint8ClampedArray(height * 4)
      for (let y = 0; y < height; y++) {
        const i = ys[y],
          hi = y ? ys[y - 1] : i
        let v = bins[i]
        for (let k = i + 1; k < hi; k++) v = Math.max(v, bins[k])
        const [r, g, b] = colors[clamp(Math.round(255 * (1 + (v + cfg.boost) / cfg.range)), 0, 255)]
        const addr = y * 4
        column[addr] = r
        column[addr + 1] = g
        column[addr + 2] = b
        column[addr + 3] = 255
      }
      if (mid + cfg.n / 2 <= available) cache.set(mid, column)
    }
    for (let y = 0; y < height; y++) {
      const pos = (y * width + x) * 4,
        j = y * 4
      img.data[pos] = column[j]
      img.data[pos + 1] = column[j + 1]
      img.data[pos + 2] = column[j + 2]
      img.data[pos + 3] = 255
    }
  }
  return img
}
const colors = ['#48d8ba', '#ff9288', '#ffd664', '#b4c9ff', '#f0a3e0', '#b8a1f3']
function Spectro({
  s,
  track,
  name,
  cfg,
  live = false,
}: {
  s: Studio
  track?: Track
  name: string
  cfg: Config
  live?: boolean
}) {
  const events = pointer(s, 51, 10)
  const cache = useMemo(() => new Map<number, Uint8ClampedArray>(), [cfg, track, s.zoom])
  const buffer = useMemo(() => document.createElement('canvas'), [])
  const [cursor, inspect] = useState('')
  const ref = useCanvas((el) => {
    const { ctx: c, w, h } = canvas2d(el)
    const [a, b] = s.bounds,
      l = 51,
      gw = w - l - 10,
      gh = h - 24
    if (gw <= 0 || gh <= 0) return
    const x = (sec: number) => l + (gw * (sec - a)) / (b - a)
    const y = (f: number) => gh * (1 - position(f, cfg))
    c.fillStyle = '#131d2b'
    c.fillRect(0, 0, w, h)
    if (track) {
      const width = Math.min(Math.ceil(gw), Math.ceil((b - a) * 96)),
        height = Math.round(gh)
      if (buffer.width !== width || buffer.height !== height) {
        cache.clear()
        buffer.width = width
        buffer.height = height
      }
      const ctx = buffer.getContext('2d')!
      const img = spectrogram(track, cfg, live ? s.head : track.samples.length, a, b, height, width, cache)
      ctx.putImageData(img, 0, 0)
      c.drawImage(buffer, l, 0, gw, gh)
      c.save()
      c.beginPath()
      c.rect(l, 0, gw, gh)
      c.clip()
      for (const k of [
        ...(cfg.partials ? [1, 2, 3, 4, 5, 6, 7, 8] : []),
        ...(cfg.sub ? [0.5, 1 / 3, 0.25] : []),
      ]) {
        c.beginPath()
        let connected = false
        c.setLineDash(k < 1 ? [4, 4] : [])
        c.lineWidth = k === 1 ? 1.6 : 1
        c.strokeStyle = k < 1 ? '#fda3d5' : k === 1 ? '#c3ff72' : '#76f8e493'
        for (let i = 0; i <= gw; i += 3) {
          const hz = cfg.f0 || at(track.frames, a + (i / gw) * (b - a))?.hz
          if (!hz) {
            connected = false
            continue
          }
          if (connected) c.lineTo(l + i, y(k * hz))
          else c.moveTo(l + i, y(k * hz))
          connected = true
        }
        c.stroke()
      }
      c.restore()
    } else {
      c.fillStyle = '#9ba8c3'
      c.font = '13px "Pretendard Variable"'
      c.textAlign = 'center'
      c.fillText(
        name === '가이드' ? '이 연습에는 가이드가 없습니다.' : '녹음하거나 비교 파일을 불러오세요.',
        w / 2,
        gh / 2,
      )
    }
    c.fillStyle = '#c4cce1'
    c.font = '11px "Manrope Variable"'
    c.textAlign = 'right'
    const marks = cfg.log
      ? [10, 20, 40, 80, 100, 200, 300, 500, 800, 1000, 2000, 3000, 5000, 8000, 10000, 16000, 20000]
      : Array.from({ length: 6 }, (_, i) => Math.round(frequency(i / 5, cfg)))
    let prev = h + 40
    for (const f of marks) {
      const py = y(f)
      if (py < 0 || py > gh || prev - py < 19) continue
      prev = py
      c.fillText(String(f), l - 8, clamp(py + 4, 11, gh - 2))
      c.fillStyle = '#9fb2d22a'
      c.fillRect(l, py, gw, 1)
      c.fillStyle = '#c4cce1'
    }
    c.textAlign = 'center'
    const count = Math.max(2, Math.floor(gw / 100))
    for (let i = 0; i < count; i++) {
      const t = a + ((b - a) * i) / count
      c.fillText(seconds(t, true), x(t) + 16, h - 7)
    }
    c.fillText('Hz', 24, h - 7)
    // A short color strip tracks the same technique decision as the evidence panel.
    if (track)
      for (let x = 0; x < gw; x += 3) {
        const point = at(track.frames, a + ((b - a) * x) / gw)
        if (!point) continue
        const i = techniques.indexOf(label(point, s.shown).split(' · ')[0])
        if (i >= 0) {
          c.fillStyle = colors[i]
          c.fillRect(x + l, gh, 3, 5)
        }
      }
    if (s.loop) {
      c.fillStyle = '#ffda6040'
      c.fillRect(clamp(x(s.loop[0]), l, w), 0, clamp(x(s.loop[1]), l, w) - clamp(x(s.loop[0]), l, w), gh)
    }
    if (x(s.time) >= l && x(s.time) < w) {
      c.fillStyle = '#fff'
      c.fillRect(x(s.time), 0, 1.5, gh)
    }
    if (track && track === s.song.guide) drawLyrics(c, s, x, y, 0, gh, true)
  })
  const f = at(track?.frames, s.time)
  return (
    <div className="sonogram" data-live={live}>
      <div className="row spread">
        <strong>{name}</strong>
        <span>
          {cursor || (f?.hz ? f.hz.toFixed(1) + ' Hz' : '—') + '　' + (f ? f.level.toFixed(1) + ' dBFS' : '')}
        </span>
      </div>
      <canvas
        ref={ref}
        aria-label={name + ' 스펙트로그램'}
        {...events}
        onPointerLeave={() => inspect('')}
        onPointerMove={(e) => {
          events.onPointerMove(e)
          if (s.mode || !track) return
          const box = e.currentTarget.getBoundingClientRect(),
            [a, b] = s.bounds
          const t = a + clamp((e.clientX - box.left - 51) / (box.width - 61), 0, 1) * (b - a)
          const hz = frequency(clamp(1 - (e.clientY - box.top) / (box.height - 24), 0, 1), cfg)
          const bins = spectrum(track.samples, (t - track.start) * SR, cfg.n)
          inspect(
            seconds(t, true) +
              ' · ' +
              Math.round(hz) +
              ' Hz · ' +
              bins[Math.min(bins.length - 1, Math.round((hz * cfg.n) / SR))].toFixed(1) +
              ' dB',
          )
        }}
      />
    </div>
  )
}
function Spectrum({ cfg, a, b }: { cfg: Config; a?: Acoustics; b?: Acoustics }) {
  const ref = useCanvas((el) => {
    const { ctx: c, w, h } = canvas2d(el)
    c.font = '10px sans-serif'
    c.textAlign = 'left'
    for (let i = 0; i <= 4; i++) {
      const y = ((h - 22) * i) / 4
      c.fillStyle = '#e8ecf2'
      c.fillRect(29, y, w - 30, 1)
      c.fillStyle = '#556375'
      c.fillText(String(-i * 25), 0, y + 9)
    }
    const x = (hz: number) => 30 + position(hz, cfg) * (w - 40)
    for (let i = 0; i < 6; i++) {
      const f = frequency(i / 6, cfg)
      c.fillText(String(Math.round(f)), x(f), h - 3)
    }
    for (const [item, color] of [
      [a, '#7052bd'],
      [b, '#00705a'],
    ] as const) {
      if (!item) continue
      c.beginPath()
      c.lineWidth = 1.6
      c.setLineDash(item === a ? [5, 3] : [])
      c.strokeStyle = color
      for (
        let j = Math.max(1, Math.ceil((cfg.min * cfg.n) / SR));
        j < Math.min(item.bins.length, (cfg.max * cfg.n) / SR);
        j++
      )
        c.lineTo(x((j * SR) / cfg.n), clamp(-(item.bins[j] + cfg.boost) / 100, 0, 1) * (h - 22))
      c.stroke()
      c.fillStyle = color
      item.formants.forEach((f, i) => {
        if (f > cfg.min && f < cfg.max) c.fillText('F' + (i + 1), x(f), item === a ? 12 : 25)
      })
    }
  })
  return <canvas className="spectrum" ref={ref} aria-label="보컬 주파수 스펙트럼" />
}
const pc = (x?: number) => (x == null ? '—' : Math.round(x * 100) + '%')
function Evidence({ s, f, name }: { s: Studio; f?: Frame; name: string }) {
  const ai = f?.ai
  const recent = s.liveOn && name === '수강생'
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
        {name} <b>{fullLabel(f, s.shown)}</b>
      </h3>
      {guidePitch?.method && <small>{guideMethods[guidePitch.method]}</small>}
      <p>{describe(f, s.shown)}</p>
      {(
        [
          [
            guidePitch
              ? guidePitch.method === 'rmvpe'
                ? '피치 검출 점수'
                : guidePitch.method === 'split' || !guidePitch.frameRate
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
          ['브레시 AI', ai?.breathy],
          ['2–4 kHz 비중', f?.ring],
          ['4–8 kHz 비중', f?.air],
        ] as const
      ).map(([name, num]) => (
        <div className="metric" key={name}>
          <span>{name}</span>
          <i>
            <b style={{ width: pc(num ?? 0) }} />
          </i>
          <strong>{pc(num)}</strong>
        </div>
      ))}
      <p>
        중심 주파수 {f?.center ? Math.round(f.center) + ' Hz' : '—'} · 모음 추정 {ai?.vowel ?? '—'} · 밝기{' '}
        {pc(ai?.bright)} · 기식성 {pc(ai?.breath)}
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
      <th>{key}</th>
      <td>{a ? fn(a) : '—'}</td>
      <td>{b ? fn(b) : '—'}</td>
    </tr>
  )
  return (
    <table className="values">
      <thead>
        <tr>
          <th>분석 지표</th>
          <th>{previous ? '이전 녹음' : '가이드'}</th>
          <th>{demo ? '예시' : '수강생'}</th>
        </tr>
      </thead>
      <tbody>
        {list('기준 F0 · Hz', (x) => v(x.f0 || null))}
        {list('HNR · dB', (x) => v(x.hnr))}
        {list('CPP · dB', (x) => v(x.cpp))}
        {list('틸트 · dB/oct', (x) => v(x.tilt))}
        {list('H1−H2 · dB', (x) => v(x.harmonics[0] - x.harmonics[1]))}
        {[0, 1, 2, 3, 4].map((i) => list('F' + (i + 1) + ' · Hz', (x) => String(x.formants[i] ?? '—')))}
        {[2, 3, 4].map((k, i) => list('F0/' + k + ' · dB', (x) => v(x.subs[i])))}
      </tbody>
    </table>
  )
}
function ConfigPanel({ cfg, update }: { cfg: Config; update: (c: Partial<Config>) => void }) {
  return (
    <div className="config" role="group" aria-label="스펙트로그램 표시 설정">
      <label>
        FFT 크기
        <select value={cfg.n} onChange={(e) => update({ n: +e.target.value })}>
          {[512, 1024, 2048, 4096, 8192, 16384].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label>
        하한 Hz
        <input
          type="number"
          min={0}
          max={cfg.max - 1}
          value={cfg.min}
          onChange={(e) => update({ min: clamp(+e.target.value, 0, cfg.max - 1) })}
        />
      </label>
      <label>
        상한 Hz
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
        주파수 축
        <select value={+cfg.log} onChange={(e) => update({ log: !!+e.target.value })}>
          <option value={1}>로그</option>
          <option value={0}>선형</option>
        </select>
      </label>
      <label>
        색상
        <select
          value={cfg.palette}
          onChange={(e) => update({ palette: e.target.value as Config['palette'] })}
        >
          {Object.keys(palettes).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        기준 F0 · Hz
        <input
          type="number"
          step={0.1}
          min="0"
          max="2094"
          placeholder="자동"
          value={cfg.f0 || ''}
          onChange={(e) => update({ f0: clamp(+e.target.value, 0, 2094) })}
        />
      </label>
      <label className="wide">
        감도 {cfg.boost} dB
        <input
          type="range"
          min="-30"
          max="40"
          value={cfg.boost}
          onChange={(e) => update({ boost: +e.target.value })}
        />
      </label>
      <label className="wide">
        표시 범위 {cfg.range} dB
        <input
          type="range"
          min="25"
          max="125"
          value={cfg.range}
          onChange={(e) => update({ range: +e.target.value })}
        />
      </label>
      <div className="wide stack">
        <label>
          <input
            type="checkbox"
            checked={cfg.partials}
            onChange={() => update({ partials: !cfg.partials })}
          />
          배음 H1–H8
        </label>
        <label>
          <input type="checkbox" checked={cfg.sub} onChange={() => update({ sub: !cfg.sub })} />
          서브하모닉스
        </label>
      </div>
    </div>
  )
}
export function Expert({ s }: { s: Studio }) {
  const [cfg, change] = useState<Config>(
    () => JSON.parse(localStorage.getItem('expert') || 'null') ?? initial,
  )
  const [config, show] = useState(false),
    [name, rename] = useState('트왱')
  const [measured, set] = useState<{ results: Acoustics[]; time: number }>()
  const values = measured?.results ?? []
  const revision = useRef(0)
  const [error, fail] = useState('')
  const pending = useRef<object | null>(null),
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
        worker.postMessage(pending.current)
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
    const parts = [a, b].map((track) => {
      const point = at(track?.frames, time)
      if (!track || !point || point.level <= s.prefs.gate) return null
      const wave = new Float32Array(10000 * 2)
      const mid = Math.round((point.t - track.start) * SR),
        start = mid - 10000
      wave.set(track.samples.subarray(Math.max(0, start), mid + 10000), Math.max(0, -start))
      return { wave, hz: cfg.f0 || point.hz }
    })
    const message = { parts, n: cfg.n, time, revision: revision.current }
    if (!ready.current) {
      pending.current = message
      return
    }
    ready.current = false
    engine.current.postMessage(message)
  }, [s.time, cfg, s.mode, a, b, b?.frames, error, s.prefs.gate])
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
    <section className="lab" aria-label="음향 분석실">
      {s.liveOn ? (
        <Monitor s={s} />
      ) : (
        !s.comparison &&
        (s.song.lyrics || s.song.kind === '내 파일' || s.song.kind === 'YouTube') && <LyricBar s={s} />
      )}
      <div className="chart-head row">
        <h2>
          <ScanLine />
          스펙트로그램
        </h2>
        <button
          className={'mini ' + (config ? 'active' : '')}
          aria-expanded={config}
          onClick={() => show(!config)}
        >
          <SlidersHorizontal />
          FFT 설정
        </button>
        <Zoom s={s} />
      </div>
      {config && (
        <>
          <ConfigPanel cfg={cfg} update={update} />
          {s.current && (
            <button
              className="mini"
              onClick={() => {
                const p = s.current!.conditions
                const text = [
                  cfg.n + ' FFT · ' + cfg.min + '–' + cfg.max + ' Hz',
                  cfg.log ? '로그' : '선형',
                  '표시 ' + cfg.range + ' dB',
                  p ? p.a4 + ' Hz · 감지 ' + p.gate + ' dBFS · 지연 ' + p.latency + ' ms' : '입력 조건 미상',
                  s.coach.comparisonName || '가이드',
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
              이 범위의 분석 조건 기록
            </button>
          )}
        </>
      )}
      <div className="auditions row" role="group" aria-label="트랙별 듣기">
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
              className={'mini ' + (s.audition === id ? 'active' : '')}
              disabled={s.liveOn || s.waiting}
              aria-pressed={s.audition === id}
              onClick={() => s.auditionTrack(id)}
            >
              {name}
              {s.audition === id ? ' 정지' : ' 듣기'}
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
            가이드로 복귀
            <X />
          </button>
        )}
        <small className="listen-hint">
          {s.liveOn
            ? '실시간 피치는 먼저 표시하고 SwiftF0 분석이 끝난 구간부터 보정합니다.'
            : s.activeLoop
              ? '같은 구간을 처음부터 비교합니다.'
              : '그래프를 드래그하면 같은 구간을 반복해 들을 수 있어요.'}
        </small>
      </div>
      <div className="lab-grid">
        <div className="field">
          <Spectro s={s} track={a} name={s.comparison ? '이전 녹음' : '가이드'} cfg={cfg} />
          <Spectro s={s} track={b} name={s.demo ? '예시 보컬' : '수강생'} cfg={cfg} live={s.liveOn} />
          <div className="strip-key row">
            {techniques.map((label, i) => (
              <span key={label}>
                <i style={{ background: colors[i] }} />
                {label}
              </span>
            ))}
          </div>
          <div className="row spectral-caption">
            <span>
              {cfg.n} FFT · {(SR / cfg.n).toFixed(1)} Hz/bin
            </span>
            <span>실선　배음</span>
            <span>점선　분수배</span>
          </div>
        </div>
        <div className="readout">
          <div className="row spread">
            <h3>
              <AudioLines />
              음향 분석
            </h3>
            <small>{measured ? seconds(measured.time, true) : '계산 중…'}</small>
          </div>
          {error ? (
            <p role="alert">분석 엔진 오류 · {error}</p>
          ) : (
            <Values a={values[0]} b={values[1]} previous={!!s.comparison} demo={s.demo} />
          )}
        </div>
      </div>
      <details open className="more">
        <summary>주파수 스펙트럼과 배음 레벨</summary>
        <div className="row spread">
          <span className="violet">┄　{s.comparison ? '이전 녹음' : '가이드'}</span>
          <small>dBFS · Hz</small>
          <span className="teal">━　{s.demo ? '예시 보컬' : '수강생'}</span>
        </div>
        <Spectrum cfg={cfg} a={values[0]} b={values[1]} />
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
      <details open className="more">
        <summary>AI 판정 근거와 신뢰도</summary>
        <div className="two">
          <Evidence s={s} f={fa} name={s.comparison ? '이전 녹음' : '가이드'} />
          <Evidence s={s} f={fb} name={s.demo ? '예시 보컬' : '수강생'} />
        </div>
        {b && !s.demo && !s.liveOn && (
          <div className="row rerun">
            <button className="mini" onClick={() => s.reanalyze()}>
              녹음 정밀 재분석
            </button>
            <small>
              현재 입력 기준으로 녹음의 첫 부분과 끝을 포함해 16 ms마다 피치를 다시 계산합니다. 저장한 녹음의
              분석값도 갱신됩니다.
            </small>
          </div>
        )}
        {s.demo && <p>예시는 합성음입니다. 직접 녹음하거나 파일을 열면 학습 모델 점수를 볼 수 있습니다.</p>}
        <p>
          클린·언클린은 EMVD 모델의 두 출력입니다. 왜곡 점수 70% 초과와 주기성 88% 미만이 함께 나타날 때
          언클린으로 표시합니다. 벨팅·브레시는 Vibrato v2.2의 별도 분류입니다. 모델 점수는 실제 정답률과
          다릅니다.
        </p>
        <p>
          트왱은 주기성 74% 초과, 2–4 kHz 비중 16% 초과, 4–8 kHz 비중 16% 미만, 중심 주파수 1,050 Hz 초과를
          사용한 추정입니다. 모음·마이크의 영향이 크며 검증된 확률은 없습니다. 비브라토는 피치의 반복 변동에서
          측정합니다.
        </p>
        <div className="row calibrate">
          <BookMarked />
          <strong>맞춤 음색 예시</strong>
          <select aria-label="추가할 음색" value={name} onChange={(e) => rename(e.target.value)}>
            {techniques.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button className="mini" onClick={calibrate}>
            현재 발성 추가
          </button>
        </div>
        <p>
          실제 음성에서 두 종류 이상 저장하면 가장 가까운 음색이 뚜렷할 때 맞춤 표시가 우선합니다. 현재
          프로필에만 적용됩니다.
        </p>
        <div className="row tags">
          {s.shown.map((e, i) => (
            <button className="mini" key={i} onClick={() => s.setExamples(s.shown.filter((_, j) => i !== j))}>
              {e.label} <Trash2 />
            </button>
          ))}
        </div>
      </details>
      <details className="more">
        <summary>분석 방법과 해석</summary>
        <p>
          그래프 아래 색 띠는 시점별 대표 음색 추정입니다. 클린과 다른 특징이 함께 검출되면 상세 패널에 둘 다
          표시합니다. 색이 없는 구간은 소리가 없거나 판정이 불확실합니다.
        </p>
        <p>
          같은 색상·감도·주파수 축을 두 트랙에 사용합니다. 재생 위치 전후 100 ms 구간에서{' '}
          {(values[0] ?? values[1])?.engine ?? '분석 엔진'}의 Burg 포먼트(상한 5,500 Hz), 교차상관 HNR,
          시간·퀘프런시 평활화를 끈 CPP를 계산합니다. 무성음과 고음에서 포먼트 추정은 불안정합니다.
        </p>
        <p>
          틸트는 125 Hz부터 약 5 kHz까지 ⅓옥타브별 평균 파워의 기울기입니다. 배음과 분수배의 값은 해당 주파수
          근방의 피크입니다. 점선은 예상 위치이며 성분의 존재를 보장하지 않습니다. 기본음의 배수 오류가
          의심되면 기준 F0를 지정하고 FFT 크기를 키워 확인하세요.
        </p>
      </details>
    </section>
  )
}
