import { Command } from '../../Command.tsx'
import { useMemo, useState, useRef } from 'react'
import { type Segment, SR, clamp } from '../../audio/core.ts'
import { decode, saveFile } from '../../audio/io.ts'
import { tr } from '../tools/catalog.ts'
import { Check, Field, Num } from '../fields.tsx'
import { Choose, context, History, span, signed, type ToolProps } from '../tools/shared.tsx'
import { selectedFrames } from '../analysis.ts'
import { regionCues } from '../tools/words.ts'
import { Plot } from './UI.tsx'
import {
  clock,
  readSensors,
  sensorLayer,
  assignChannel,
  plotRange,
  annotated,
  channelScale,
  pairChannels,
  waveform,
  drops,
  type Measurement,
  type SensorChannel,
} from './instruments.ts'
// Match settings only to the local file that supplied the samples.
async function measurementKey(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) return ''
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return 'signal-' + Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
}
type Pins = [number, number, number, number]
function useClock() {
  const [pins, set] = useState<Pins>([0, 1, 0, 1])
  const clk = useMemo(() => clock([pins[0], pins[1]], [pins[2], pins[3]]), [pins])
  const labels = [tr('센서', 'Sensor', 'センサー'), tr('소리', 'Audio', '音声')]
  const controls = (
    <>
      <p>
        {tr(
          '같은 사건 두 곳의 원시각을 초 단위로 맞추세요. 원자료의 시계는 그대로 둡니다.',
          'Enter two matching events in seconds. Source times stay intact.',
          '対応する二点の秒数を入力。元の時刻を保持。',
        )}
      </p>
      <div className="fields">
        {[0, 2, 1, 3].map((i) => (
          <Num
            key={i}
            title={labels[+(i >= 2)] + ' ' + (i % 2 ? 'B' : 'A') + ' (s)'}
            min={-1e11}
            max={1e11}
            step={0.0001}
            value={pins[i]}
            set={(n) => set(pins.map((v, k) => (k === i ? n : v)) as Pins)}
          />
        ))}
      </div>
      {clk ? (
        <small>
          Δ A {signed(clk.delay * 1000, ' ms')} · Δ B {signed((clk.delay + clk.drift) * 1000, ' ms')} · Δ B−A{' '}
          {signed(clk.drift * 1000, ' ms')} · {clk.rate.toFixed(6)}×
        </small>
      ) : (
        <p>
          {tr(
            '두 시계 모두 B가 A보다 뒤여야 합니다.',
            'Both B times must follow A.',
            '両方ともAより後にBを設定。',
          )}
        </p>
      )}
    </>
  )
  return { pins, set, clk, controls }
}
const invalid = () =>
  tr(
    '파일의 첫 행과 시간 순서를 확인하세요.',
    'Check the header and increasing times.',
    '見出しと時刻の順序を確認。',
  )
function Sensor(p: ToolProps) {
  const { s, r, id } = p,
    { guide, voice, listen, song, add, here, c, go } = context(p)
  const [sheet, load] = useState<Measurement>(),
    [error, warn] = useState(''),
    [file, name] = useState(''),
    [fingerprint, identify] = useState(''),
    [word, write] = useState('')
  const token = useRef(0)
  const { pins, set, clk, controls } = useClock()
  const audio = voice ?? guide
  const modify = (j: number, update: Partial<SensorChannel>) =>
    load((m) => m && { ...m, channels: assignChannel(m.channels, j, update) })
  const lines = regionCues(song.lyrics?.cues ?? [], [0, song.duration], song.duration)
  const place = lines.find(({ cue, end }) => cue.t <= r[0] && r[0] < end)
  const cue = place?.cue
  const aligned: Segment | undefined =
    sheet && clk && audio
      ? [
          Math.max(0, clk.audio(sheet.times[0])),
          Math.min(s.duration, clk.audio(sheet.times.at(-1)! + sheet.period)),
        ]
      : undefined
  const desc = word.trim() || cue?.original || cue?.text || ''
  const roles: [string, string][] = [
    ['raw', tr('미지정', 'Unassigned', '未指定')],
    ['belt', tr('호흡 벨트', 'Belt', '呼吸ベルト')],
    ['oral', tr('입', 'Oral', '口')],
    ['nasal', tr('코', 'Nasal', '鼻')],
    ['pressure', tr('압력', 'Pressure', '圧力')],
    ['flow', tr('기류', 'Airflow', '気流')],
  ]
  return (
    <>
      <p>
        {tr(
          '계측 자료는 이 창에서만 읽습니다. 첫 열은 증가하는 초 또는 ms입니다. 빈칸은 결측입니다.',
          'External data stays in this view. First column in increasing seconds or ms. Blanks are missing.',
          '計測ファイルはこの画面のみ。最初の列は秒またはmsで昇順。空欄は欠損。',
        )}
      </p>
      {!audio && (
        <div className="tools">
          {tr(
            '소리와 겹쳐 보려면 가이드나 녹음을 여세요.',
            'Open a guide or recording to align sound.',
            '音を重ねるにはガイドか録音を開きます。',
          )}
          {go('JP')}
        </div>
      )}
      <small>
        CSV / TSV · {id === 'N061' ? 'time_s,belt[V]' : 'time_ms,oral[L/s],nasal[L/s],pressure[Pa]'} · ≤32 MB
      </small>
      <input
        type="file"
        aria-label="CSV / TSV"
        accept=".csv,.tsv,.txt,text/csv"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          const t = ++token.current
          e.target.value = ''
          load(undefined)
          warn('')
          name(f.name)
          try {
            if (f.size > 32 * 1024 * 1024) throw Error()
            const bytes = await f.arrayBuffer()
            const hash = await measurementKey(bytes)
            const m = readSensors(new TextDecoder().decode(bytes))
            if (token.current !== t) return
            identify(hash)
            write('')
            if (id === 'N061') m.channels[0].role = 'belt'
            const a = m.times[0],
              z = m.times.at(-1)!
            load(m)
            set([a, z, r[0], r[0] + z - a])
          } catch {
            if (token.current === t) warn(invalid())
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      {sheet && (
        <>
          <b>
            {file} · {sheet.times.length} · Δt ≈ {+(sheet.period * 1000).toPrecision(6)} ms
          </b>
          {controls}
          {!!lines.length && (
            <Choose
              name={tr('발음 구간', 'Sound interval', '発音区間')}
              value={
                place && Math.abs(r[0] - place.cue.t) < 0.001 && Math.abs(r[1] - place.end) < 0.001
                  ? String(place.i)
                  : ''
              }
              items={[
                ['', tr('선택한 범위', 'Selected range', '選択範囲')],
                ...lines.map(({ cue, i, end }): [string, string] => [
                  String(i),
                  span([cue.t, end]) + ' · ' + (cue.original || cue.text),
                ]),
              ]}
              set={(v) => {
                if (!v) return
                const target = lines.find((q) => q.i === +v)
                if (target) {
                  write('')
                  p.select([target.cue.t, target.end])
                }
              }}
            />
          )}
          {clk && (
            <>
              <div className="tools">
                {span(r)} {listen(audio)}
                {aligned && aligned[1] - aligned[0] >= 0.05 && (
                  <button onClick={() => p.select(aligned)}>
                    {tr('계측 구간 보기', 'Show measured span', '計測範囲を表示')}
                  </button>
                )}
              </div>
              {audio && (
                <Plot
                  lines={[selectedFrames(audio.frames, r).map((f) => ({ t: f.t, y: f.level }))]}
                  range={r}
                  marks={pins.slice(2)}
                  description="dBFS"
                />
              )}
              {sheet.channels.map((ch, i) => {
                const scaled = channelScale(ch),
                  gaps = sheet.missing[i],
                  data = sensorLayer(sheet, i, clk, r)
                return (
                  <div key={i} data-channel={i + 1} className="tool-line">
                    <strong>
                      CH {i + 1} · {ch.name} · {scaled ? ch.unit : tr('원신호', 'Raw', '生信号')}
                      {!scaled &&
                        ch.unit &&
                        ' · ' + tr('표기 단위', 'Declared unit', '表記単位') + ' ' + ch.unit}
                    </strong>
                    {data.length ? (
                      <Plot
                        lines={[data]}
                        bounds={plotRange(data)}
                        range={r}
                        gap={Infinity}
                        marks={pins.slice(2)}
                        description={ch.name}
                      />
                    ) : (
                      <small>
                        {tr('이 구간에는 표본이 없습니다.', 'No samples in range.', '区間内に標本なし。')}
                      </small>
                    )}
                    <small>
                      {tr('누락', 'Missing', '欠損')} {gaps.length}
                    </small>
                    {!!gaps.length && (
                      <details>
                        <summary>{tr('소리 시각으로 보기', 'Audio times', '音声時刻')}</summary>
                        {gaps.slice(0, 200).map(([a, b]) => (
                          <small style={{ display: 'block' }} key={a}>
                            {+clk.audio(a).toFixed(6)} – {+clk.audio(b).toFixed(6)} s
                          </small>
                        ))}
                      </details>
                    )}
                    <div className="fields">
                      <Choose
                        name={'CH ' + (i + 1)}
                        items={roles}
                        value={ch.role}
                        set={(role) => modify(i, { role })}
                      />
                      <Field
                        title={tr('채널 이름', 'Channel', 'チャンネル名')}
                        value={ch.name}
                        set={(name) => modify(i, { name })}
                      />
                    </div>
                    <details>
                      <summary>{tr('단위와 교정 정보', 'Units & calibration', '単位と校正')}</summary>
                      <small>
                        {tr(
                          '계측기 정보가 모두 있을 때만 (원신호 − 영점) × 배율로 표시합니다.',
                          '(raw − zero) × gain only with complete calibration.',
                          '校正情報が揃う場合のみ (生信号 − 零点) × 倍率。',
                        )}
                      </small>
                      <div className="fields">
                        <Field
                          title={tr('단위', 'Unit', '単位')}
                          value={ch.unit}
                          set={(unit) => modify(i, { unit })}
                        />
                        <Field
                          title={tr('영점', 'Zero', '零点')}
                          value={ch.zero}
                          set={(zero) => modify(i, { zero })}
                        />
                        <Field
                          title={tr('배율', 'Gain', '倍率')}
                          value={ch.gain}
                          set={(gain) => modify(i, { gain })}
                        />
                      </div>
                    </details>
                  </div>
                )
              })}
              <Field
                title={
                  tr('선택한 발음', 'Selected sound', '選択した発音') +
                  (cue ? ' · ' + (cue.original || cue.text) : '')
                }
                value={word}
                set={write}
              />
              <div className="tools">
                <button
                  disabled={
                    !desc || !audio || !sheet.times.some((t) => clk.audio(t) >= r[0] && clk.audio(t) < r[1])
                  }
                  onClick={() =>
                    void saveFile(
                      'Stvorhy-sensors.csv',
                      new TextEncoder().encode(annotated(sheet, clk, r, desc)),
                      'text/csv',
                    ).catch(s.error)
                  }
                >
                  {tr('주석 내보내기', 'Export annotation', '注釈出力')} CSV
                </button>
                <Command
                  symbol="save"
                  label={tr('동기점과 설정 저장', 'Save alignment and settings', '同期と設定を保存')}
                  onClick={() =>
                    add({
                      tag: file,
                      text: desc,
                      values: pins,
                      link: fingerprint || undefined,
                      data: JSON.stringify(sheet.channels),
                    })
                  }
                />
              </div>
            </>
          )}
          <History
            p={p}
            rows={here.filter(
              (e) =>
                e.tag === file &&
                (!e.link || e.link === fingerprint) &&
                e.key === c.key &&
                e.tempo === c.tempo &&
                e.take === s.current?.id &&
                e.values?.length === 4,
            )}
          >
            {(e) => (
              <Command
                symbol="open"
                label={tr('설정 불러오기', 'Restore settings', '設定を復元')}
                onClick={() => {
                  try {
                    const ch: SensorChannel[] = JSON.parse(e.data ?? '')
                    if (
                      !Array.isArray(ch) ||
                      ch.length !== sheet.channels.length ||
                      !ch.every(
                        (v) =>
                          v &&
                          ['name', 'unit', 'gain', 'role', 'zero'].every(
                            (k) => typeof v[k as keyof SensorChannel] === 'string',
                          ),
                      )
                    )
                      throw Error()
                    load({ ...sheet, channels: ch })
                    set(e.values as Pins)
                    write(e.text)
                    p.select(e.range)
                    warn('')
                  } catch {
                    warn(invalid())
                  }
                }}
              />
            )}
          </History>
        </>
      )}
    </>
  )
}
function Egg(p: ToolProps) {
  const { s } = p,
    { add, logs } = context(p)
  const [enabled, enable] = useState(false),
    [file, name] = useState(''),
    [fingerprint, identify] = useState(''),
    [data, load] = useState<Float32Array[]>(),
    [error, warn] = useState(false)
  const [flip, swap] = useState(false),
    [negative, invert] = useState(false),
    [start, seek] = useState(0),
    [width, size] = useState(0.1)
  const { clk, pins, set, controls } = useClock()
  const token = useRef(0)
  const mic = data?.[+flip],
    egg = data?.[+!flip]
  const candidates = useMemo(() => (mic && egg && clk ? drops(mic, egg, clk) : []), [mic, egg, clk])
  const hasVariation = useMemo(() => egg?.some((x) => Math.abs(x - egg[0]) > 1e-7), [egg])
  const seconds = (mic?.length ?? 0) / SR
  const q: Segment = [start, Math.min(start + width, seconds)]
  const sign = negative ? -1 : 1
  return (
    <>
      <p>
        {tr(
          '마이크와 전극을 따로 녹음한 스테레오 자료를 쓰세요. 44.1 kHz에서 살펴보며 원본 파일은 기기에 남습니다.',
          'Use stereo mic and electrode channels. Local review at 44.1 kHz.',
          'マイクと電極の独立したステレオ資料を使用。端末内で44.1 kHzで確認。',
        )}
      </p>
      <Check
        title={tr('실제 전극 채널이 있습니다', 'I have an electrode channel', '実際の電極信号あり')}
        value={enabled}
        set={(v) => {
          enable(v)
          token.current++
          load(undefined)
          p.player.stop()
        }}
      />
      <input
        type="file"
        accept="audio/*"
        aria-label="Mic + EGG"
        disabled={!enabled}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          const id = ++token.current
          e.target.value = ''
          warn(false)
          load(undefined)
          p.player.stop()
          try {
            const bytes = await f.arrayBuffer()
            const hash = await measurementKey(bytes)
            if (id !== token.current) return
            const { left, right } = await decode(bytes)
            if (id !== token.current) return
            if (!right || !pairChannels(left, right) || left.length < SR * 0.05) {
              warn(true)
              return
            }
            name(f.name)
            swap(false)
            invert(false)
            size(Math.min(0.1, left.length / SR))
            identify(hash)
            load([left, right])
            set([0, left.length / SR, 0, left.length / SR])
            seek(0)
          } catch (e) {
            if (id === token.current) s.error(e)
          }
        }}
      />
      {error && (
        <p role="alert">
          {tr(
            '서로 다른 두 채널이 필요합니다.',
            'Two distinct channels required.',
            '異なる2チャンネルが必要。',
          )}
        </p>
      )}
      {mic && egg && enabled && (
        <>
          <b>
            {file} · {seconds.toFixed(3)} s
          </b>
          <Check
            title={flip ? 'Mic R · EGG L' : 'Mic L · EGG R'}
            value={flip}
            set={(x) => {
              p.player.stop()
              set([pins[2], pins[3], pins[0], pins[1]])
              if (clk) {
                seek(clamp(clk.sensor(start), 0, seconds - 0.005))
                size(clamp(width / clk.rate, 0.005, seconds))
              }
              swap(x)
            }}
          />
          <Check title="EGG × −1" value={negative} set={invert} />
          {!hasVariation && (
            <p role="alert">
              {tr(
                '전극 채널의 변화가 없습니다. 채널과 연결 상태를 확인하세요.',
                'Flat electrode channel. Check the channels and connection.',
                '電極チャンネルに変化がありません。割当と接続を確認してください。',
              )}
            </p>
          )}
          {controls}
          {clk && (
            <>
              <div className="fields">
                <Num title="t (s)" min={0} max={seconds - 0.005} step={0.001} value={start} set={seek} />
                <Num title="Δt (s)" min={0.005} max={seconds} step={0.001} value={width} set={size} />
              </div>
              {['Mic', 'EGG', 'ΔEGG'].map((ch, i) => {
                const layer = waveform(
                  i ? egg : mic,
                  q,
                  i ? clk : clock([0, 1], [0, 1])!,
                  i ? sign : 1,
                  i === 2,
                )
                return (
                  <div key={ch}>
                    <small>
                      {ch} · {span(q)}
                    </small>
                    {layer.length ? (
                      <Plot
                        lines={[layer]}
                        range={q}
                        bounds={plotRange(layer)}
                        gap={Infinity}
                        marks={pins.slice(2)}
                        description={ch}
                      />
                    ) : (
                      <small>
                        {tr(
                          '동기점과 구간을 확인하세요.',
                          'Check anchors and window.',
                          '同期点と範囲を確認。',
                        )}
                      </small>
                    )}
                  </div>
                )
              })}
              <div className="tools">
                <button onClick={() => p.player.play('Mic', [mic.slice(q[0] * SR, q[1] * SR)], q)}>
                  ▶ Mic
                </button>
                <button
                  onClick={() =>
                    add({
                      tag: file,
                      link: fingerprint || undefined,
                      text: (flip ? 'R/L' : 'L/R') + (negative ? ' × −1' : ''),
                      values: [...pins, +flip, +negative, seconds],
                      range: q,
                      take: undefined,
                      source: undefined,
                    })
                  }
                >
                  {tr('조건 저장', 'Save setup', '条件を保存')}
                </button>
              </div>
              <p>
                {tr(
                  '20 ms 단위 감쇠 후보입니다. 두 신호를 보고 직접 판단하세요.',
                  '20 ms attenuation candidates. Check both signals by hand.',
                  '20 ms単位の減衰候補。両信号を確認。',
                )}
              </p>
              <small>
                {candidates.length} · {tr('처음 200개', 'First 200', '先頭200件')}
              </small>
              <div className="tools">
                {candidates.slice(0, 200).map((x) => (
                  <button
                    key={x.range[0]}
                    onClick={() => {
                      seek(Math.max(0, x.range[0] - 0.05))
                      size(x.range[1] - x.range[0] + 0.1)
                    }}
                  >
                    {span(x.range)} ·{' '}
                    {x.kind === 'quiet'
                      ? tr('두 채널 약함 · 무성 후보', 'Both low · quiet candidate', '両方低下・無声候補')
                      : tr('전극 감쇠·단절 후보', 'Electrode dropout candidate', '電極低下・途切れ候補')}
                  </button>
                ))}
              </div>
            </>
          )}
          <History
            p={p}
            rows={logs.filter(
              (e) =>
                e.tag === file &&
                (!e.link || e.link === fingerprint) &&
                e.values?.length === 7 &&
                e.values[6] === seconds,
            )}
          >
            {(e) => (
              <button
                onClick={() => {
                  p.player.stop()
                  set(e.values!.slice(0, 4) as Pins)
                  swap(!!e.values![4])
                  invert(!!e.values![5])
                  seek(e.range[0])
                  size(e.range[1] - e.range[0])
                }}
              >
                {tr('조건 다시 적용', 'Reapply setup', '条件を再適用')}
              </button>
            )}
          </History>
        </>
      )}
    </>
  )
}
export default function Instruments(p: ToolProps) {
  return p.id === 'N072' ? <Egg {...p} /> : <Sensor {...p} />
}
