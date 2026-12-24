import { useEffect, useState } from 'react'
import { SR, midi, noteName, type Segment, type Track } from '../../audio/core.ts'
import { decode, saveFile } from '../../audio/io.ts'
import { measureRegion } from '../../audio/region.ts'
import type { VowelPoint } from '../../audio/vowels.ts'
import { Check, Num, Field } from '../fields.tsx'
import { percentile, centralSpread, selectedFrames, voiced } from '../analysis.ts'
import { source, synth } from '../acoustics.ts'
import { excerpt } from '../listening.ts'
import { context, signed, History, Choose, Trace, needVoice, type ToolProps } from './shared.tsx'
import { label, tr } from './catalog.ts'
import { read } from '../../history.ts'
import { sameTake } from '../book.ts'
import { validBatch } from './validate.ts'
import { SteadySelection, microHint } from './SteadySelection.tsx'
import { cycles, harmonicDistance, type micro, available, pcm } from './research.ts'
function Egg(p: ToolProps) {
  const [channels, set] = useState<Float32Array[]>(),
    [flip, reverse] = useState(false),
    [invert, polarity] = useState(false),
    [delay, shift] = useState(0),
    [enabled, enable] = useState(false),
    [from, seek] = useState(0),
    [error, warn] = useState(false)
  const mic = channels?.[+flip],
    egg = channels?.[+!flip]
  const samples = (x: Float32Array, ms = 0) =>
    x
      .slice(Math.round(from * SR), Math.round((from + 2) * SR))
      .map((_, i) => x[Math.round((from - ms / 1000) * SR) + i] ?? 0)
  return (
    <>
      <Check
        title={tr(
          '두 번째 신호는 실제 전극 입력입니다',
          'I have a real electrode channel',
          '実際の電極信号があります',
        )}
        value={enabled}
        set={enable}
      />
      <input
        type="file"
        accept="audio/*"
        disabled={!enabled}
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          set(undefined)
          seek(0)
          warn(false)
          try {
            const { left, right } = await decode(file)
            if (right && right.some((v, i) => v !== left[i])) set([left, right])
            else warn(true)
          } catch (e) {
            p.s.error(e)
          }
        }}
      />
      {error && (
        <p>
          {tr(
            '서로 다른 두 채널이 필요합니다.',
            'Two distinct channels required.',
            '別々の2チャンネルが必要です。',
          )}
        </p>
      )}
      {mic && egg && enabled && (
        <>
          <Check title={flip ? 'Mic R · EGG L' : 'Mic L · EGG R'} value={flip} set={reverse} />
          <Check title="EGG × −1" value={invert} set={polarity} />
          <div className="fields">
            <Num title="EGG Δ ms" min={-500} max={500} step={0.1} value={delay} set={shift} />
            <Num title="t (s)" min={0} max={mic.length / SR} step={0.01} value={from} set={seek} />
          </div>
          <svg className="tool-trace" viewBox="0 0 420 160">
            {[mic, egg].map((x, j) => {
              const part = samples(x, j ? delay : 0).slice(0, Math.round(SR * 0.05)),
                peak = part.reduce((a, v) => Math.max(a, Math.abs(v)), 0.001)
              return (
                <polyline
                  key={j}
                  fill="none"
                  stroke={j ? '#087256' : '#5045a0'}
                  points={Array.from(
                    part,
                    (v, i) =>
                      (i * 420) / part.length +
                      ',' +
                      (40 + 80 * j - ((34 * v) / peak) * (j && invert ? -1 : 1)),
                  ).join(' ')}
                />
              )
            })}
          </svg>
          <small>
            Mic / EGG · {from.toFixed(3)} – {(from + 0.05).toFixed(3)} s
          </small>
          <button onClick={() => p.player.play('Mic', [samples(mic)], p.r)}>▶ Mic</button>
        </>
      )}
    </>
  )
}
function Batch(p: ToolProps) {
  const { s, r } = p,
    { take, add, here } = context(p),
    items = context(p)
      .c.records.filter((v) => take && sameTake(v, take))
      .map((take) => ({ take }))
  const [n, size] = useState(4096),
    [low, setLow] = useState(200),
    [high, setHigh] = useState(3500),
    [omit, exclude] = useState(''),
    [skip, drop] = useState<string[]>([]),
    [running, working] = useState(false),
    [csv, result] = useState('')
  const gate = take?.conditions?.gate ?? s.prefs.gate
  const compute = async (
    config: {
      n: number
      low: number
      high: number
      gate: number
      omit: string
      ids: string[]
      range: Segment
      version: string
    },
    save = true,
  ) => {
    const spans = config.omit
      .split(',')
      .map((x) => x.split('-').map(Number))
      .filter((x) => x.length === 2 && x[0] >= 0 && x[1] > x[0])
    const lines = ['take,frames,median_Hz,band_dB']
    const profile = s.coach.profile
    for (const id of config.ids) {
      const take = items.find((i) => i.take.id === id)?.take
      if (!take || profile !== s.coach.profile) return
      const song = await read(id)
      if (!song?.student || profile !== s.coach.profile) return
      const rows = measureRegion(song.student!, config.range, { ...config, partial: 1 }).points.filter(
        (v) => v.f0 > 0 && !spans.some((q) => v.t >= q[0] && v.t < q[1]),
      )
      lines.push(
        [
          take.id,
          rows.length,
          rows.length ? percentile(rows.map((x) => x.f0)).toFixed(2) : '',
          rows.length ? percentile(rows.map((x) => x.band)).toFixed(2) : '',
        ].join(','),
      )
    }
    const data = JSON.stringify(config)
    result(lines.join('\n') + '\n# ' + data)
    if (save) add({ data, tag: config.version, text: config.ids.length + ' × ' + config.n })
  }
  const run = (...args: Parameters<typeof compute>) => {
    if (running) return
    working(true)
    void compute(...args)
      .catch(s.error)
      .finally(() => working(false))
  }
  return (
    <>
      {!take ? (
        needVoice()
      ) : (
        <>
          <div className="fields">
            <Choose
              name="FFT"
              value={String(n)}
              set={(k) => size(+k)}
              items={['2048', '4096', '8192'].map((x) => [x, x])}
            />
            <Num title="Hz ↓" value={low} min={10} max={high - 1} set={setLow} />
            <Num title="Hz ↑" value={high} min={low + 1} max={16000} set={setHigh} />
          </div>
          <Field
            title={tr('제외 초 (예 1-2,3-4)', 'Exclude seconds (1-2,3-4)', '除外する秒 (1-2,3-4)')}
            value={omit}
            set={exclude}
          />
          {items.map((x) => (
            <Check
              key={x.take.id}
              title={new Date(x.take.created).toLocaleString()}
              value={!skip.includes(x.take.id)}
              set={(v) => drop(v ? skip.filter((y) => y !== x.take.id) : [...skip, x.take.id])}
            />
          ))}
          <button
            disabled={running || !items.length || skip.length === items.length}
            onClick={() =>
              run({
                n,
                low,
                high,
                gate,
                omit,
                range: r,
                ids: items.filter((x) => !skip.includes(x.take.id)).map((x) => x.take.id),
                version: 'region/1',
              })
            }
          >
            {tr('일괄 계산', 'Calculate', '一括計算')}
          </button>
          {csv && (
            <>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{csv}</pre>
              <button
                onClick={() =>
                  void saveFile('analysis.csv', new TextEncoder().encode(csv), 'text/csv').catch(s.error)
                }
              >
                CSV ↓
              </button>
            </>
          )}
          <History p={p} rows={here}>
            {(e) => (
              <button
                disabled={!e.data}
                onClick={() => {
                  let settings: unknown
                  try {
                    settings = JSON.parse(e.data!)
                  } catch {
                    return
                  }
                  if (
                    validBatch(
                      settings,
                      (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[1] > v[0],
                    ) &&
                    settings.ids.every((k: string) => items.some((z) => z.take.id === k))
                  )
                    run(settings, false)
                  else s.notify(tr('선택한 녹음이 없습니다.', 'Takes unavailable.', '録音がありません。'))
                }}
              >
                {tr('같은 설정으로 재계산', 'Repeat calculation', '同条件で再計算')}
              </button>
            )}
          </History>
        </>
      )}
    </>
  )
}
function Vowels(p: ToolProps & { voice: Track }) {
  const { r, s, voice, id } = p,
    { add, c, listen, take } = context(p)
  const [points, set] = useState<VowelPoint[]>(),
    [vowel, pick] = useState('あ'),
    [report, show] = useState<ReturnType<typeof micro>>()
  const [confirm, check] = useState(false)
  const [reason, hold] = useState<string>()
  const lab = id === 'E07'
  const q = available(voice, r)
  useEffect(() => {
    set(undefined)
    show(undefined)
    hold(undefined)
    if (lab && !confirm) return
    if (lab && (q[1] - q[0] < 0.8 - 1e-8 || q[1] - q[0] > 6 + 1e-8)) {
      set([])
      hold('length')
      return
    }
    const worker = new Worker(new URL('../../audio/expert.worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => set([])
    worker.onmessage = ({ data }) => {
      set(data.paths?.[0] ?? [])
      show(data.report)
      hold(data.reason)
    }
    const start = Math.max(r[0], voice.start),
      end = Math.min(r[1], start + 12),
      samples = lab ? pcm(voice, q) : excerpt(voice, [start, end])
    if (!samples) {
      set([])
      worker.terminate()
      return
    }
    const input = {
      samples,
      frames: selectedFrames(voice.frames, lab ? q : [start, end]),
      start,
      gate: s.conditions?.gate ?? s.prefs.gate,
    }
    worker.postMessage(lab ? { micro: input } : { vowels: [input] }, [samples.buffer])
    return () => worker.terminate()
  }, [voice, r[0], r[1], confirm, lab])
  const insufficient = tr(
    '관측 부족 · 겹침·고음·불규칙 구간을 피해 모음을 다시 선택하세요.',
    'Insufficient evidence. Choose a stable solo vowel.',
    '測定不足。安定した単独の母音を選択してください。',
  )
  if (lab)
    return (
      <>
        <p>
          {tr(
            '연구용 · 0.8~6초 · 성대 진동 주기 추정 · Burg F1–F3 보정 추정',
            'Research · 0.8–6 s · estimated cycles · estimated Burg F1–F3 correction',
            '研究用 · 0.8–6秒 · 周期推定 · Burg F1–F3補正推定',
          )}
        </p>
        <Check
          title={tr(
            '비브라토와 거친 발성이 없는 지속 모음',
            'Steady vowel without vibrato or roughness',
            '揺れや粗さのない持続母音',
          )}
          value={confirm}
          set={check}
        />
        {confirm &&
          (report ? (
            <div className="tool-line">
              Jitter {report.jitter.toFixed(3)} % · Shimmer {report.shimmer.toFixed(3)} %<br /> H1−H2{' '}
              {signed(report.raw, ' dB')} · H1*−H2* {signed(report.corrected, ' dB')} · n={report.pulses}
            </div>
          ) : points ? (
            (microHint(reason) ?? insufficient)
          ) : (
            '…'
          ))}
        {listen(voice, q)}
        <SteadySelection p={p} voice={voice} range={q} />
      </>
    )
  const good = points?.filter((x) => x.agreement >= 3 && x.hz < 450) ?? []
  const hz = percentile(good.map((p) => p.hz)),
    f1 = percentile(good.map((p) => p.f1)),
    f2 = percentile(good.map((p) => p.f2))
  const stable =
    good.length >= 5 &&
    centralSpread(good.map((p) => p.f1)) < 170 &&
    centralSpread(good.map((p) => p.f2)) < 260
  const rows = (c.book.entries ?? [])
    .filter((e) => e.tool === 'E01' && e.tag === vowel && e.values)
    .sort((a, b) => Math.abs(a.values![0] - hz) - Math.abs(b.values![0] - hz))
  const xy = (a: number, b: number) => [350 - (b - 400) / 10, 8 + (a - 150) / 8]
  return (
    <>
      <Choose
        name={tr('모음', 'Vowel', '母音')}
        value={vowel}
        set={pick}
        items={Array.from('あいうえお', (x) => [x, x])}
      />
      <svg className="tool-trace" viewBox="0 0 365 180">
        <text x="4" y="16" fontSize="12">
          F1 ↓
        </text>
        <text x="300" y="176" fontSize="12">
          ← F2
        </text>
        {rows.map((e) => {
          const [x, y] = xy(e.values![1], e.values![2])
          return (
            <circle
              key={e.id}
              cx={x}
              cy={y}
              r="5"
              fill="#7750a0"
              opacity={Math.abs(e.values![0] - hz) < 30 ? 0.85 : 0.3}
            />
          )
        })}
        {stable &&
          good.map((x) => {
            const [a, b] = xy(x.f1, x.f2)
            return <circle key={x.t} cx={a} cy={b} r="2" fill="#006753" />
          })}
      </svg>
      {!points ? (
        '…'
      ) : !stable ? (
        <p>{insufficient}</p>
      ) : (
        <>
          <b>
            {noteName(midi(hz))} · F1 {f1.toFixed()} Hz · F2 {f2.toFixed()} Hz
          </b>
          {id === 'E05' ? (
            [f1, f2].map((v, i) => {
              const x = harmonicDistance(v, hz)
              return (
                <p key={i}>
                  F{i + 1} − H{x.k} · {signed(x.delta, ' Hz')}
                </p>
              )
            })
          ) : (
            <button
              disabled={!take}
              onClick={() =>
                add({
                  tag: vowel,
                  values: [hz, f1, f2],
                  text: noteName(midi(hz)),
                  range: [r[0], Math.min(r[1], r[0] + 12)],
                })
              }
            >
              + {vowel}
            </button>
          )}
        </>
      )}
      {listen(voice)}
      <History p={p} rows={rows} />
    </>
  )
}
export function Lab(p: ToolProps) {
  const { s, r, id } = p,
    { voice, take, listen, logs, add } = context(p)
  const [word, write] = useState(''),
    [mark, pick] = useState('+'),
    [metric, select] = useState('H1−H2')
  if (id === 'E08') return <Egg {...p} />
  if (id === 'E06') return <Batch {...p} />
  if (id === 'E04') {
    const desc: Record<string, string> = {
      'H1−H2':
        '첫 두 배음의 레벨 차이 · F1에 민감|First two harmonic levels, sensitive to F1|第1・第2倍音の差。F1の影響あり',
      CPP: '켑스트럼 봉우리의 두드러짐 · 소음과 창에 민감|Cepstral peak prominence, affected by noise and window|ケプストラムピークの突出。雑音と窓に依存',
      Tilt: '옥타브당 에너지 기울기 · 모음과 마이크에 민감|Spectral slope per octave, affected by vowel and mic|オクターブ当たりの傾き。母音とマイクに依存',
    }
    const example = (other: boolean) => {
      const a = synth({ ...source, width: 0, tilt: other && metric === 'Tilt' ? 16 : 10 })
      if (other && metric === 'CPP') return a.map((v) => v + (Math.random() - 0.5) * 0.1)
      if (other && metric === 'H1−H2')
        return a.map((v, i) => v * 0.8 + 0.1 * Math.sin((2 * Math.PI * i * source.pitch) / SR))
      return a
    }
    return (
      <>
        <Choose name="dB" value={metric} items={Object.keys(desc).map((x) => [x, x])} set={select} />
        <p>{label(desc[metric])}</p>
        <p>
          {tr(
            '같은 음과 입력 조건에서 비교하세요. 주기나 유성부가 부족하면 수치를 보류합니다.',
            'Compare like pitch and input. Missing periods or voicing withhold values.',
            '同じ音と入力で比較。周期不足は保留。',
          )}
        </p>
        <div className="tools">
          {[false, true].map((v) => (
            <button key={+v} onClick={() => p.player.play(v ? 'B' : 'A', [example(v)], r)}>
              {tr('합성', 'Synth', '合成')} {v ? 'B' : 'A'}
            </button>
          ))}
          {listen(voice, r, tr('원본', 'Original', '原音'))}
        </div>
      </>
    )
  }
  if (!voice || s.conditions?.mixed) return needVoice()
  const frames = selectedFrames(voice.frames, r)
  if (id === 'E02') {
    const items = cycles(frames)
    return (
      <>
        <Trace lines={[undefined, frames]} r={r} />
        {listen(voice)}
        <p>
          {tr(
            '주기별 속도 · 폭 · 첫 중심 대비 이동 · 크기 변화',
            'Rate, width, centre shift and level range per cycle',
            '周期ごとの速さ・幅・中心移動・音量差',
          )}
        </p>
        {!items.length
          ? '—'
          : items.map((v) => (
              <div className="tool-line" key={v.t}>
                {v.t.toFixed(2)}s · {v.rate.toFixed(2)} Hz · {v.width.toFixed()} ct ·{' '}
                {signed(100 * (v.center - items[0].center), ' ct')} · {v.level.toFixed(1)} dB
              </div>
            ))}
        <small>
          σ Hz ·{' '}
          {items.length
            ? Math.sqrt(
                items.reduce(
                  (n, v) => n + (v.rate - items.reduce((sum, y) => sum + y.rate, 0) / items.length) ** 2,
                  0,
                ) / items.length,
              ).toFixed(2)
            : '—'}
        </small>
      </>
    )
  }
  if (id === 'E03') {
    const hz = percentile(frames.filter(voiced).map((f) => f.hz))
    const rows = logs
      .filter((e) => !word || e.text.includes(word))
      .sort((a, b) => Math.abs(a.value! - hz) - Math.abs(b.value! - hz))
    return (
      <>
        <Field
          title={tr('기법 이름 · 여러 개는 쉼표로', 'Techniques, comma separated', '技法名・カンマ区切り')}
          value={word}
          set={write}
        />
        <div className="tools">
          {['+', '−', '?'].map((k) => (
            <button key={k} aria-pressed={mark === k} onClick={() => pick(k)}>
              {k}
            </button>
          ))}
          <button
            disabled={!word.trim() || !take || !Number.isFinite(hz)}
            onClick={() =>
              add({
                text: word,
                tag: mark,
                value: Math.round(hz),
                author: s.coach.book.teacher ? 'teacher' : 'self',
              })
            }
          >
            + {tr('예시', 'Example', '例')}
          </button>
        </div>
        {listen(voice)}
        {['+', '−', '?'].map((k) => (
          <details key={k} open>
            <summary>{k} Hz</summary>
            <History p={p} rows={rows.filter((e) => e.tag === k)} />
          </details>
        ))}
      </>
    )
  }
  return <Vowels {...p} voice={voice} />
}
