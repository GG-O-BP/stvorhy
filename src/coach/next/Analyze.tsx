import { useEffect, useState, useMemo, useRef } from 'react'
import {
  SR,
  type Frame,
  type Track,
  type Segment,
  clamp,
  seconds,
  midi,
  noteName,
  at,
} from '../../audio/core.ts'
import { source, synth } from '../acoustics.ts'
import { mono, saveFile } from '../../audio/io.ts'
import { Field, Num, Check } from '../fields.tsx'
import {
  context,
  span,
  cut,
  History,
  signed,
  needVoice,
  needGuide,
  Choose,
  type ToolProps,
} from '../tools/shared.tsx'
import { useTakes } from '../tools/Next.tsx'
import { tr, label } from '../tools/catalog.ts'
import { selectedFrames, corrected, type Edit } from '../analysis.ts'
import { term } from '../../i18n/index.ts'
import { defaultTiers, fromLyrics, formatGrid, parseGrid, scaleGrid, type Tier } from '../textgrid.ts'
import bench from './bench.json'
import { available, pcm } from '../tools/research.ts'
import { SteadySelection, microHint } from '../tools/SteadySelection.tsx'
import sustained from './sustained.json'
import {
  probes,
  benchmark,
  references,
  matchPitch,
  octaveCandidates,
  bins,
  detectionFile,
  type Counts,
  type Reference,
} from './detection.ts'
import {
  agreement,
  closestResonance,
  versions,
  margins,
  formatDifference,
  type Report,
  type Variants,
} from './comparison.ts'
import {
  cellsOf,
  identifiedInput,
  groupCells,
  spread,
  heatmap,
  virtual,
  examplesVowel,
  gridSubset,
  combineTiers,
  lanes,
  songTiers,
} from './layers.ts'
import { Plot } from './UI.tsx'

const names: Record<string, string> = {
  quiet: '무음|Silence|無音',
  steady: '지속음|Steady|持続',
  octave: '강한 2배음|Strong H2|強い第2倍音',
  decay: '약한 끝음|Fade|弱い語尾',
  fast: '빠른 런|Run|速い音列',
  bleed: '반주 누음|Bleed|伴奏漏れ',
  solo: '독창|Solo|独唱',
  mix: '반주 혼합|Mix|伴奏混合',
}
function Rate({ name, counts: x }: { name: string; counts: Counts }) {
  const show = (k: number, n = x.sung) => (n ? k + '/' + n + ' · ' + ((100 * k) / n).toFixed(1) + '%' : '—')
  const metrics = [
    [tr('검출', 'Detected', '検出'), show(x.sung - x.missing)],
    [tr('음정 일치', 'Pitch hits', '音高一致'), show(x.hit)],
    [tr('미검출', 'Missed', '未検出'), show(x.missing)],
    [tr('옥타브 오류', 'Octave', 'オクターブ誤り'), show(x.octave)],
    [tr('다른 음정 오류', 'Other pitch errors', 'その他の音高誤り'), show(x.other)],
    [tr('무성에서 오검출', 'False voiced', '無声の誤検出'), show(x.falseVoiced, x.quiet)],
  ]
  return (
    <details className="tool-line" data-rate={name}>
      <summary>
        {name} · {x.sung ? '±50 ct ' + show(x.hit) : 'FP ' + show(x.falseVoiced, x.quiet)}
      </summary>
      {metrics.map(([k, n]) => (
        <small key={k}>
          {k}　{n}
        </small>
      ))}
      <small>
        {tr('정답 없음 · 제외', 'Unlabelled · omitted', '正解なし・除外')} {x.unknown}
      </small>
    </details>
  )
}
function CompareDetector(p: ToolProps) {
  const { voice, go } = context(p)
  const [probe, load] = useState<ReturnType<typeof probes>>(),
    [ref, set] = useState<Reference[]>(),
    [error, warn] = useState(false),
    [allowed, permit] = useState(false)
  const [source, name] = useState('')
  const epoch = useRef(0)
  return (
    <>
      <p>
        {tr(
          '반주가 섞이면 검출률이 크게 달라집니다. 음정 일치와 미검출은 유성 주석을, 오검출은 무성 주석을 기준으로 셉니다.',
          'Accompaniment changes detection. Pitch scores use voiced labels. False positives use unvoiced labels.',
          '伴奏で検出率が変わります。音高は有声、誤検出は無声の正解ラベルで集計。',
        )}
      </p>
      <b>
        MIR-1K · {bench[0].files} · {tr('독립 주석', 'Independent labels', '独立注釈')}
      </b>
      <small>
        {tr('실시간 검출기', 'Live detector', 'ライブ検出器')} · 16 kHz · 16 ms · −55 dBFS ·{' '}
        {tr('선별한 샘플', 'Selected sample', '抽出標本')}
      </small>
      {bench.map((x) => (
        <Rate key={x.name} name={label(names[x.name])} counts={x.counts} />
      ))}
      <button onClick={() => load(probes())}>
        {tr('합성 신호 여섯 가지로 검사', 'Run six synthetic probes', '6種の合成信号で確認')}
      </button>
      {probe?.map((x) => (
        <Rate key={x.name} name={label(names[x.name])} counts={x.counts} />
      ))}
      <h4>{tr('내 녹음과 대조', 'Check my recording', '自分の録音と照合')}</h4>
      {!voice ? (
        needVoice()
      ) : (
        <>
          <small>
            {tr(
              '절대 초와 Hz 두 열입니다. 0은 무성, 빈칸은 미확인입니다.',
              'Absolute s and Hz. 0 unvoiced, blank unknown.',
              '絶対秒とHz。0は無声、空欄は不明。',
            )}{' '}
            CSV · time_s,hz
          </small>
          <Check
            title={tr(
              '사용 허락이 있는 독립 주석입니다.',
              'I have permission to use these independent labels.',
              '利用許可のある独立注釈です。',
            )}
            value={allowed}
            set={(v) => {
              permit(v)
              epoch.current++
              warn(false)
              set(undefined)
            }}
          />
          <input
            aria-label="time_s,hz"
            type="file"
            disabled={!allowed}
            accept=".csv,.tsv"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              e.target.value = ''
              warn(false)
              set(undefined)
              name(f.name)
              const token = ++epoch.current
              try {
                if (f.size > 12e6) throw Error()
                const data = references(await f.text())
                if (token === epoch.current) set(data)
              } catch {
                if (token === epoch.current) warn(true)
              }
            }}
          />
          {error && (
            <p role="alert">
              {tr(
                '시간 순서와 열 이름을 확인하세요.',
                'Check time order and header.',
                '時刻順と見出しを確認。',
              )}
            </p>
          )}
          {allowed && ref && (
            <Rate
              name={source + ' · ' + (voice.engine ?? '—')}
              counts={benchmark(
                ref.filter((x) => x.t >= p.r[0] && x.t < p.r[1]),
                voice.frames,
              )}
            />
          )}
        </>
      )}
      {go('N064')}
    </>
  )
}
function Octave(p: ToolProps) {
  const { s, r } = p,
    { voice, take, guide, listen, add, here, go } = context(p)
  const [index, pick] = useState(0),
    [time, move] = useState(r[0]),
    [saving, busy] = useState(false)
  useEffect(() => {
    pick(0)
    move(voice?.frames.find((f) => f.t >= r[0] && f.t < r[1] && f.hz > 0)?.t ?? r[0])
  }, [r[0], r[1], take?.id])
  const candidates = useMemo(
    () => (voice ? octaveCandidates(voice, guide, r) : []),
    [voice, guide, r[0], r[1]],
  )
  if (!voice || !take) return needVoice()
  const selected = candidates[index]
  const lookup = at(voice.frames, clamp(time, ...r))
  const point =
    selected?.f ??
    (lookup && lookup.t >= r[0] && lookup.t < r[1] && Math.abs(lookup.t - time) < 0.018 ? lookup : undefined)
  const t = point?.t ?? r[0]
  const hz = point?.hz ?? 0,
    target = at(guide?.frames, t),
    g = selected?.guideHz ?? (target && Math.abs(target.t - t) < 0.026 ? target.hz : undefined)
  const q: Segment = selected?.range ?? [Math.max(r[0], t - 0.05), Math.min(r[1], t + 0.08)]
  const a4 = take.conditions?.a4 ?? 440
  const marks = [0.5 * hz, hz, 2 * hz],
    high = clamp(2.4 * hz, 1200, 10000)
  const check = g && hz ? matchPitch(g, hz) : undefined
  const last = take.edits?.at(-1)
  const edits = take.edits?.filter((e) => e.range[0] <= t && t < e.range[1]) ?? []
  const revised = (f: Frame | undefined, target: boolean) =>
    f ? corrected([f], edits, target, a4)[0]?.hz : undefined
  const pitch = (v?: number) => (v && v > 0 ? v.toFixed(1) + ' Hz ' + noteName(midi(v, a4)) : '—')
  const commit = (changes: Edit[]) => {
    if (s.current?.id !== take.id || saving) return
    busy(true)
    void s
      .revise(changes)
      .catch(s.error)
      .finally(() => busy(false))
  }
  const review = (action: Edit['action'], value: number) => {
    commit([...(take.edits ?? []), { range: q, action, value }])
  }
  return (
    <>
      <p>
        {tr(
          '원 추정치를 보며 반·배 후보와 원음을 확인하세요. 음이름이 같아도 옥타브 차이는 남습니다.',
          'Listen against half and double candidates. Chroma agreement keeps any octave error.',
          '元の推定値の半分と倍を試聴。同じ音名でもオクターブ差を保持。',
        )}
      </p>
      <Choose
        name={tr('검토할 후보', 'Candidate', '確認候補')}
        items={[
          ['-1', tr('직접 지정', 'Set time', '時刻指定')],
          ...candidates.map((v, i): [string, string] => [
            String(i),
            span(v.range) + ' · ' + v.f.hz.toFixed(1) + ' Hz',
          ]),
        ]}
        value={String(selected ? index : -1)}
        set={(v) => pick(+v)}
      />
      {!selected && (
        <Num title="t (s)" min={r[0]} max={r[1]} step={0.001} value={clamp(time, ...r)} set={move} />
      )}
      {!hz ? (
        <p>{tr('이 위치에 추정치가 없습니다.', 'No estimate here.', 'この位置に推定なし。')}</p>
      ) : (
        <>
          <b>{marks.map((f) => f.toFixed(1) + ' Hz ' + noteName(midi(f, a4))).join(' · ')}</b>
          {check && (
            <span>
              ♪ {g?.toFixed(1)} Hz · {signed(check.cents, ' ct')} · {tr('음이름', 'Chroma', '音名')}{' '}
              {check.chroma ? '✓' : '×'} · {tr('높이', 'Pitch', '音高')} {check.same ? '✓' : '×'}
            </span>
          )}
          {!!edits.length && (
            <p className="next-match" role="status">
              {tr('보정 후', 'Reviewed', '補正後')} · {tr('내 소리', 'Voice', '自分')}{' '}
              {pitch(revised(point, false))}
              {g ? ' · ' + tr('가이드', 'Guide', 'ガイド') + ' ' + pitch(revised(target, true)) : ''}
            </p>
          )}
          <Plot
            lines={[bins(voice, t, 8192, high)]}
            description={tr('원음의 스펙트럼', 'Source spectrum', '原音スペクトル')}
            marks={marks}
            range={[0, high]}
            bounds={[-100, 0]}
            gap={9}
          />
          <small>0 – {Math.round(high)} Hz · −100 – 0 dBFS</small>
          <div className="tools">
            {listen(voice, cut(q, 0.25), '▶ ' + span(q))}
            {listen(guide, cut(q, 0.25), '♪ ' + span(q))}
            {marks.map((f, i) => (
              <button
                key={i}
                onClick={() =>
                  p.player.play(
                    String(f),
                    [
                      Float32Array.from(
                        { length: 0.6 * SR },
                        (_, k) =>
                          0.15 * Math.sin((2 * Math.PI * f * k) / SR) * Math.sin((Math.PI * k) / (0.6 * SR)),
                      ),
                    ],
                    q,
                  )
                }
              >
                ▶ {['½', '1', '2'][i]}×
              </button>
            ))}
          </div>
          <div className="tools">
            <button
              onClick={() =>
                add({
                  tag: '✓',
                  value: hz,
                  range: q,
                  text: tr('실제 높이로 확인', 'Confirmed pitch', '実音を確認'),
                })
              }
            >
              {tr('원래 높이 유지', 'Keep pitch', '元の高さ')}
            </button>
            <button
              onClick={() =>
                add({ tag: '?', range: q, text: tr('가이드 점검', 'Check guide', 'ガイドを確認') })
              }
            >
              {tr('가이드 의심 표시', 'Flag guide', 'ガイドを保留')}
            </button>
          </div>
          <details>
            <summary>
              {tr('검토 후 이 구간만 보정', 'Correct only after review', '確認後に区間補正')} · {span(q)}
            </summary>
            <div className="tools">
              {[-1, 1].map((x) => (
                <button key={x} disabled={saving} onClick={() => review('내 옥타브', x)}>
                  {tr('내 소리', 'Voice', '自分')} {signed(x)} oct
                </button>
              ))}
              {guide &&
                [-1, 1].map((x) => (
                  <button key={x} disabled={saving || !g} onClick={() => review('목표 옥타브', x)}>
                    {tr('가이드', 'Guide', 'ガイド')} {signed(x)} oct
                  </button>
                ))}
            </div>
          </details>
        </>
      )}
      {last && (last.action === '내 옥타브' || last.action === '목표 옥타브') ? (
        <button disabled={saving} onClick={() => commit(take.edits!.slice(0, -1))}>
          {tr('마지막 수정 취소', 'Undo last edit', '最後の編集を戻す')} · {span(last.range)}
        </button>
      ) : null}
      {selected && (
        <button onClick={() => s.coach.browse('N065', q)}>
          {tr('이 후보만 내보내기', 'Export this candidate', 'この候補のみ書き出す')} →
        </button>
      )}
      <History p={p} rows={here.filter((e) => e.take === take.id)} />
      {go('N065')}
    </>
  )
}
function Confidence(p: ToolProps) {
  const { s, r } = p,
    { voice, take, listen, go } = context(p)
  if (!voice || !take) return needVoice()
  const rows = selectedFrames(voice.frames, r)
  return (
    <>
      <p>
        {tr(
          '원래 초와 구간 안 초, Hz, 유성 후보, 신뢰도, 보류 이유, 수정 이력을 보냅니다. 빠진 값과 제외한 높이는 빈칸입니다.',
          'Absolute and relative seconds, Hz, voicing, confidence, holds and edit history. Missing and excluded results are blank.',
          '絶対・相対秒、Hz、有声候補、信頼度、保留理由、編集履歴。欠損・除外は空欄。',
        )}
      </p>
      <b>
        {voice.engine ?? '—'} · {span(r)} · {rows.length}
      </b>
      <small>
        {tr(
          '서로 다른 엔진의 신뢰도는 직접 비교할 수 없습니다.',
          'Confidence scales vary by engine.',
          '信頼度の尺度はエンジンごとに異なります。',
        )}
      </small>
      <Plot
        lines={[rows.map((f) => ({ t: f.t, y: f.confidence ?? NaN }))]}
        range={r}
        description={tr('신뢰도', 'Confidence', '信頼度')}
        gap={0.024}
        bounds={[0, 1]}
      />
      <div className="tools">
        {listen(voice)}
        <button
          onClick={() =>
            void saveFile(
              'Stvorhy-frames.csv',
              new TextEncoder().encode(detectionFile(voice, take, r)),
              'text/csv',
            ).catch(s.error)
          }
        >
          {tr('선택 구간 저장', 'Export selection', '区間を出力')} CSV
        </button>
        {go('N064')}
      </div>
    </>
  )
}

// Each run has its own worker. Closing the view, moving the loop or changing
// the input cancels both engines and prevents a stale result being displayed.
function useMeasure<T>(p: ToolProps, config: string) {
  const [result, set] = useState<T>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(false)
  const ref = useRef<Worker | undefined>(undefined)
  const abort = () => {
    ref.current?.terminate()
    ref.current = undefined
  }
  useEffect(() => {
    set(undefined)
    wait(false)
    warn(false)
    return abort
  }, [p.id, p.r[0], p.r[1], p.s.song, p.s.current?.id, p.s.song.student?.frames, config])
  const run = (data: unknown) => {
    abort()
    const w = new Worker(new URL('../../audio/expert.worker.ts', import.meta.url), { type: 'module' })
    ref.current = w
    set(undefined)
    warn(false)
    wait(true)
    const done = (value?: T) => {
      if (ref.current !== w) return
      wait(false)
      set(value)
      warn(!value)
      abort()
    }
    w.onmessage = (e) => done(e.data.result)
    w.onerror = () => done()
    w.postMessage(data)
  }
  return {
    result,
    run,
    busy,
    status: busy ? (
      <p role="status">{tr('기기에서 대조 중…', 'Comparing locally…', '端末で比較中…')}</p>
    ) : error ? (
      <p role="alert">
        {tr(
          '비교값을 얻지 못했습니다. 짧은 구간과 분석 파일을 확인하세요.',
          'Comparison unavailable. Check the short clip and analysis files.',
          '比較できません。短い区間と解析ファイルを確認。',
        )}
      </p>
    ) : null,
  }
}
function Results({ report: x }: { report: Omit<Report, 'reason'> & { reason?: string } }) {
  const held = tr('보류', 'Hold', '保留')
  const title =
    x.pass == null
      ? held
      : x.pass
        ? tr('허용차 이내', 'Within tolerance', '許容差内')
        : tr('허용차 초과', 'Outside tolerance', '許容差外')
  const engines = [x.methodA, x.methodB]
  const fmt = (v?: number) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(5))
  const axes = ['jitter', 'shimmer'] as const
  const name = { jitter: 'Jitter', shimmer: 'Shimmer' }
  return (
    <div className="tool-line pulse-report">
      <b>{title}</b>
      {microHint(x.reason) && <small>{microHint(x.reason)}</small>}
      <table
        aria-label={tr(
          '같은 구간의 주기와 진폭',
          'Cycles and amplitude for this interval',
          '同じ区間の周期と振幅',
        )}
      >
        <thead>
          <tr>
            <th scope="col">{tr('측정', 'Measure', '測定')}</th>
            <th scope="col">
              {tr('분석 A', 'Method A', '解析 A')}
              <small>{x.versions.methodA}</small>
            </th>
            <th scope="col">
              {tr('분석 B', 'Method B', '解析 B')}
              <small>{x.versions.methodB}</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">{tr('상태', 'Status', '状態')}</th>
            {engines.map((r, i) => (
              <td key={i}>{r.held ? held : tr('측정됨', 'Measured', '測定済み')}</td>
            ))}
          </tr>
          {axes.map((axis) => (
            <tr key={axis}>
              <th scope="row">{name[axis]} %</th>
              {engines.map((r, i) => (
                <td key={i}>{fmt(r[axis])}</td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row">{tr('펄스', 'Pulses', 'パルス')}</th>
            {engines.map((r, i) => (
              <td key={i}>{r.pulses}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">{tr('제외한 쌍', 'Pairs out', '除外周期対')}</th>
            {engines.map((r, i) => (
              <td key={i}>
                {r.excluded}/{r.pairs}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">{tr('제외율', 'Excluded', '除外率')}</th>
            {engines.map((r, i) => (
              <td key={i}>{r.refused == null ? '—' : (r.refused * 100).toFixed(1) + '%'}</td>
            ))}
          </tr>
        </tbody>
      </table>
      <small>A − B {x.pass == null && tr('· 참고용', '· For reference', '・参考値')}</small>
      {axes.map((axis) => {
        const diff = x[axis]
        const over = x.pass != null && diff != null && Math.abs(diff) > x.margins[axis]
        return (
          <div key={axis} className="pulse-delta" data-over={over}>
            <span>{name[axis]}</span>
            <span>{formatDifference(diff)}</span>
            {over && <b>{tr('초과', 'Outside', '超過')}</b>}
          </div>
        )
      })}
    </div>
  )
}
type ReferenceSample = (typeof sustained)[number]
function ReferenceRow({ p, x }: { p: ToolProps; x: ReferenceSample }) {
  const [clip, set] = useState<Track | null>()
  const control = x.selection === 'control'
  const width = x.file === 'synth-0' ? 0 : 90
  const name = control
    ? width
      ? tr('주기적 흔들림', 'Modulated tone', '周期的な揺れ')
      : tr('일정한 음', 'Steady tone', '一定音')
    : x.file.replace('_long_straight_', ' · ').replace('.wav', '')
  useEffect(() => {
    const c = new AbortController()
    async function load() {
      if (control) return synth({ ...source, pitch: 119, width, f1: 600, f2: 1150, tilt: 5 })
      const response = await fetch('/vocalset/' + x.file, { signal: c.signal })
      if (!response.ok) throw Error('VocalSet')
      return mono(await response.arrayBuffer(), c.signal)
    }
    load()
      .then((samples) => {
        if (!c.signal.aborted) set({ samples, start: 0, frames: [] })
      })
      .catch(() => {
        if (!c.signal.aborted) set(null)
      })
    return () => c.abort()
  }, [x])
  const r: Segment = [x.start, x.start + x.samples / SR]
  return (
    <div>
      <b>
        {name} · {span(r)}
      </b>
      <div className="tools">
        {clip ? (
          context(p).listen(clip, r, '▶ ' + tr('측정 구간', 'Measured clip', '測定区間') + ' · ' + name)
        ) : (
          <small>
            {clip === null
              ? tr('예시를 열 수 없습니다.', 'Sample unavailable.', 'サンプルを開けません。')
              : '…'}
          </small>
        )}
        {!control && <small>{x.file}</small>}
      </div>
      <Results report={{ ...x, pass: x.pass, reason: x.reason }} />
    </div>
  )
}
function ReferenceSamples({ p, synthetic }: { p: ToolProps; synthetic: boolean }) {
  const [open, toggle] = useState(false)
  const [first, choose] = useState(false)
  const selection = synthetic ? 'control' : first ? 'first' : 'center'
  const rows = sustained.filter((x) => x.selection === selection)
  const held = rows.filter((x) => x.pass == null).length
  const passed = rows.filter((x) => x.pass).length
  return (
    <details
      onToggle={(e) => {
        toggle(e.currentTarget.open)
        if (
          !e.currentTarget.open &&
          p.player.playing.startsWith('▶ ' + tr('측정 구간', 'Measured clip', '測定区間'))
        )
          p.player.stop()
      }}
    >
      <summary>
        {synthetic
          ? tr('합성 기준음', 'Synthetic controls', '合成音')
          : tr('실제 가창 · VocalSet', 'Real singing · VocalSet', '実歌唱・VocalSet')}
      </summary>
      {open && (
        <>
          {!synthetic && (
            <>
              <div className="tools">
                {[false, true].map((value) => (
                  <button
                    key={+value}
                    aria-pressed={first === value}
                    onClick={() => {
                      p.player.stop()
                      choose(value)
                    }}
                  >
                    {value
                      ? tr('처음 찾은 1초', 'First stable second', '最初の安定した1秒')
                      : tr('가운데 1.5초', 'Middle 1.5 s', '中央1.5秒')}
                  </button>
                ))}
              </div>
              <small>
                {tr(
                  '같은 다섯 녹음에서 구간만 바꿉니다. 처음 찾은 1초는 음높이로 먼저 골랐습니다. 두 분석기의 일치 여부는 나중에 확인했습니다.',
                  'Same five recordings. The first steady second is picked by pitch before testing agreement.',
                  '同じ5録音で区間だけを変更。音高で最初の1秒を選んだ後、両解析の一致を確認。',
                )}
              </small>
            </>
          )}
          <p role="status">
            {tr('허용차 이내', 'Within tolerance', '許容差内')} {passed} · {tr('초과', 'Outside', '超過')}{' '}
            {rows.length - held - passed} · {tr('보류', 'Held', '保留')} {held}
          </p>
          {rows.map((x) => (
            <ReferenceRow key={x.selection + x.file} p={p} x={x} />
          ))}
          {!synthetic && <small>VocalSet 1.2 · Wilkins, Seetharaman, Wahl &amp; Pardo · CC BY 4.0</small>}
        </>
      )}
    </details>
  )
}

function CompareMicro(p: ToolProps) {
  const { voice, listen, add, here, take } = context(p)
  const { result, run, busy, status } = useMeasure<Report>(p, '')
  const q = voice ? available(voice, p.r) : p.r,
    mixed = take?.conditions?.mixed || p.s.conditions?.mixed,
    valid = voice && !mixed && q[1] - q[0] >= 0.8 - 1e-8 && q[1] - q[0] <= 6 + 1e-8
  return (
    <>
      <p>
        {tr(
          '일정한 모음 0.8–6초를 고르세요. 안정성 기준을 벗어난 값은 참고용으로만 두고 일치 판정을 보류합니다.',
          'Choose a steady 0.8–6 s vowel. Unstable inputs are held out from agreement tests.',
          '一定の母音0.8〜6秒を選択。不安定な値は参考のみで一致判定を保留。',
        )}
      </p>
      <b>
        {tr('사전 허용차', 'Preset tolerances', '事前許容差')} · Jitter {margins.jitter} %p · Shimmer{' '}
        {margins.shimmer} %p
      </b>
      <details>
        <summary>
          {tr('측정 설정', 'Settings', '測定設定')} · A {versions.methodA} / B {versions.methodB}
        </summary>
        <small>PCM16 · 44.1 kHz · 60–450 Hz · CC · 0.1–20 ms · T ×1.3 · A ×1.6</small>
        <small>
          {tr(
            '두 펄스열의 인접 주기 쌍에 같은 길이와 비율 제한을 적용합니다. A는 입력이 불안정할 때도, B는 값이 없을 때 판정을 보류합니다.',
            'Common pair duration and ratio check. A holds unstable clips. B holds missing values.',
            '隣接周期対を共通の長さと比で確認。Aは不安定な入力、Bは欠測で保留。',
          )}
        </small>
      </details>
      {voice ? (
        <div className="tools">
          {listen(voice, q)}
          {mixed && (
            <small>
              {tr('독창 녹음을 고르세요.', 'Select a solo recording.', '独唱の録音を選択してください。')}
            </small>
          )}
          <button
            disabled={busy || !valid}
            onClick={() =>
              run({ compare: { samples: pcm(voice, q), frames: selectedFrames(voice.frames, q) } })
            }
          >
            {tr('내 녹음 측정', 'Check my recording', '自分の録音を確認')}
          </button>
          {q[1] - q[0] > 6 && (
            <button onClick={() => p.select([q[0], q[0] + 1.5])}>
              {tr('첫 1.5초', 'First 1.5 s', '先頭1.5秒')}
            </button>
          )}
        </div>
      ) : (
        needVoice()
      )}
      {voice && !busy && !mixed && <SteadySelection p={p} voice={voice} range={q} />}
      {status}
      {result && (
        <>
          <Results report={result} />
          <button
            onClick={() =>
              add({
                tag: 'J / S',
                range: q,
                text: result.pass == null ? '—' : result.pass ? '✓' : '×',
                data: JSON.stringify(result),
              })
            }
          >
            {tr('측정 결과 저장', 'Save measurements', '測定結果を保存')}
          </button>
        </>
      )}
      <ReferenceSamples p={p} synthetic />
      <ReferenceSamples p={p} synthetic={false} />
      <History p={p} rows={here}>
        {(e) => {
          try {
            const saved = JSON.parse(e.data ?? '')
            // Previously stored reports keep their original keys on disk.
            const report: Report = saved?.methodA
              ? saved
              : {
                  ...saved,
                  methodA: saved?.ngan,
                  methodB: saved?.praat,
                  versions: saved?.versions && {
                    methodA: saved.versions.ngan,
                    methodB: saved.versions.praat,
                  },
                }
            if (
              !report?.methodA ||
              !report?.methodB ||
              !report.versions ||
              !['jitter', 'shimmer', 'methodA', 'methodB'].every((k) => {
                const a = (report as unknown as Record<string, unknown>)[k]
                return (
                  a == null ||
                  typeof a === 'number' ||
                  (typeof a === 'object' &&
                    Object.values(a).every((n) => typeof n === 'boolean' || Number.isFinite(n)))
                )
              })
            )
              return null
            return (
              <small>
                {report.pass == null
                  ? tr('보류', 'Hold', '保留') + ' · ' + (microHint(report.reason) ?? '')
                  : report.pass
                    ? '✓'
                    : '×'}{' '}
                A {String(report.versions.methodA)} · B {String(report.versions.methodB)} · Δ J{' '}
                {formatDifference(report.jitter)} · Δ S {formatDifference(report.shimmer)}
              </small>
            )
          } catch {
            return null
          }
        }}
      </History>
    </>
  )
}
function Formants(p: ToolProps) {
  const { voice, listen, add, here, take } = context(p)
  const [ceiling, set] = useState(5500),
    [window, size] = useState(20),
    [selected, pick] = useState(-1),
    [time, seek] = useState(0)
  const { result, run, busy, status } = useMeasure<Variants>(p, ceiling + '-' + window)
  if (!voice) return needVoice()
  const r = available(voice, p.r)
  const elapsed = r[1] - r[0],
    t = r[0] + clamp(time, 0, elapsed)
  const origin = Math.max(voice.start, r[0])
  const band = (result?.[0]?.points ?? []).flatMap((x) => {
    const f = at(voice.frames, x.t + origin)
    const a = agreement(
      result!.flatMap((v) => closestResonance(v.points, x.t) ?? []),
      f && Math.abs(f.t - x.t - origin) < 0.03 ? f : undefined,
    )
    return a ? [{ ...a, t: x.t + origin }] : []
  })
  const current = band.find((x) => Math.abs(x.t - t) < 0.0101)
  const manual = result?.[selected] && closestResonance(result[selected].points, t - origin)
  return (
    <>
      <p>
        {tr(
          '같은 모음을 6개 설정으로 대조합니다. 고음과 불일치 구간은 후보 범위만 남깁니다.',
          'Check six settings on one vowel. High notes and disagreements show ranges only.',
          '同一母音を6設定で比較。高音と不一致は候補幅のみ。',
        )}
      </p>
      <div className="fields">
        <Num
          title={tr('분석 상한 (Hz)', 'Ceiling (Hz)', '上限 (Hz)')}
          min={3900}
          max={8000}
          value={ceiling}
          set={set}
        />
        <Num
          title={tr('짧은 창 (ms)', 'Short window (ms)', '短い窓 (ms)')}
          min={12}
          max={40}
          value={window}
          set={size}
        />
      </div>
      <div className="tools">
        {listen(voice)}
        {take?.conditions?.mixed && (
          <small>
            {tr('독창 녹음을 고르세요.', 'Select a solo recording.', '独唱の録音を選択してください。')}
          </small>
        )}
        {elapsed > 6 ? (
          <button onClick={() => p.select([r[0], r[0] + 1])}>
            {tr('첫 1초 선택', 'First second', '先頭1秒')}
          </button>
        ) : (
          <button
            disabled={busy || elapsed < 0.15 - 1e-8 || take?.conditions?.mixed}
            onClick={() => {
              pick(-1)
              seek(elapsed / 2)
              run({ variants: { samples: pcm(voice, r), ceiling, window } })
            }}
          >
            {tr('짧은 구간 분석', 'Analyze short selection', '短区間を分析')} · 0.15–6 s
          </button>
        )}
      </div>
      {status}
      {result && (
        <>
          <small>
            {tr(
              '주황은 판단 보류 · 띠의 높이는 후보 차이',
              'Orange holds · bands span candidate values',
              '橙は保留・帯は候補の幅',
            )}
          </small>
          <div aria-live="polite">
            {current ? (
              <span>
                {current.count}/6 ·{' '}
                {current.uncertain
                  ? tr('판단 보류', 'Hold', '保留')
                  : tr('후보 중앙값', 'Candidate medians', '候補の中央値')}
                　 F1{' '}
                {current.f1 != null
                  ? Math.round(current.f1)
                  : Math.round(current.lo) + '–' + Math.round(current.hi)}{' '}
                · F2{' '}
                {current.f2 != null
                  ? Math.round(current.f2)
                  : Math.round(current.low2) + '–' + Math.round(current.high2)}{' '}
                Hz
              </span>
            ) : (
              tr(
                '이 시각에는 일치하는 후보가 없습니다.',
                'No valid candidates here.',
                'この時刻に有効な候補はありません。',
              )
            )}
          </div>
          <svg className="tool-trace" viewBox="0 0 360 154" role="img" aria-label="F1 F2 Hz">
            <text x="0" y="12" fontSize={11}>
              4100
            </text>
            <text x="0" y="149" fontSize={11}>
              0 Hz
            </text>
            {band.map((x) => (
              <g key={x.t}>
                {[
                  [x.lo, x.hi],
                  [x.low2, x.high2],
                ].map(([a, b], j) => (
                  <rect
                    key={j}
                    x={34 + (320 * (x.t - r[0])) / elapsed}
                    y={146 - (b * 136) / 4100}
                    width={Math.max(0.9, 6.4 / elapsed)}
                    height={Math.max(1.6, ((b - a) * 136) / 4100)}
                    fill={x.uncertain ? '#c15b17' : j ? '#634390' : '#055d57'}
                  />
                ))}
              </g>
            ))}
            <path
              d={'M' + (34 + (320 * (t - r[0])) / elapsed) + ' 5v142'}
              stroke="currentColor"
              strokeDasharray="3 3"
            />
          </svg>
          <label>
            {seconds(t, true)}
            <input
              type="range"
              min={0}
              max={elapsed}
              step={0.005}
              value={t - r[0]}
              onChange={(e) => {
                pick(-1)
                seek(+e.target.value)
              }}
            />
          </label>
          {result.map((v, i) => {
            const x = closestResonance(v.points, t - origin)
            const valid = x && Number.isFinite(x.f1) && Number.isFinite(x.f2)
            return (
              <button key={i} disabled={!valid} aria-pressed={i === selected} onClick={() => pick(i)}>
                {v.ceiling} Hz · {v.window} ms　
                {valid ? 'F1 ' + Math.round(x.f1) + ' · F2 ' + Math.round(x.f2) : '—'}
              </button>
            )
          })}
          {manual && Number.isFinite(manual.f1) && Number.isFinite(manual.f2) && (
            <button
              onClick={() => {
                const v = result[selected],
                  x = closestResonance(v.points, t - origin)
                if (x && Number.isFinite(x.f1) && Number.isFinite(x.f2))
                  add({
                    value: v.ceiling,
                    range: r,
                    tag: v.window + ' ms',
                    text:
                      seconds(origin + x.t, true) +
                      ' · ' +
                      Math.round(x.f1) +
                      ' / ' +
                      Math.round(x.f2) +
                      ' Hz',
                    values: [v.window, x.f1, x.f2, origin + x.t],
                  })
              }}
            >
              {tr('수동 선택 기록', 'Keep manual choice', '手動選択を記録')}
            </button>
          )}
        </>
      )}
      <History p={p} rows={here} />
    </>
  )
}

function AcousticMap(p: ToolProps) {
  const { take, listen, go } = context(p),
    data = useTakes(p, true)
  const [key, pick] = useState('')
  const rows = useMemo(() => (take ? groupCells(cellsOf(take, data)) : []), [take, data])
  if (!take) return needVoice()
  const target = rows.find((x) => x.key === key) ?? rows[0]
  return (
    <>
      <p>
        {tr(
          '같은 입력 조건의 녹음에서 높이와 5 dB 단위 크기가 같은 칸입니다. 누음·포화·소음에 가까운 구간은 뺍니다.',
          'Pitch × 5 dB bins within one setup. Bleed, clipping and near-noise samples omitted.',
          '同じ入力条件で音高と5 dBごとに集計。漏れ・飽和・雑音付近を除外。',
        )}
      </p>
      {!identifiedInput(take.conditions?.device) && (
        <small>
          {tr(
            '입력 기기를 구별할 수 없어 이 녹음만 봅니다. 여러 녹음을 비교하려면 녹음 전 마이크를 이름으로 선택하세요.',
            'Input unknown. Showing just this take. Select a named microphone before recording to compare takes.',
            '入力元が特定できないためこの録音のみです。比較するには録音前にマイクを名前で選択してください。',
          )}
        </small>
      )}
      {!target ? (
        <div className="tools">
          {tr('조건에 맞는 음표가 없습니다.', 'No eligible notes.', '該当なし。')}
          {go('D01')}
          {go('L01')}
        </div>
      ) : (
        <>
          <div className="tools next-scroll">
            {rows.map(({ note, level, key, items }) => (
              <button
                key={key}
                onClick={() => {
                  p.player.stop()
                  pick(key)
                }}
                aria-pressed={key === target.key}
              >
                {noteName(note)} · {level} dBFS · ×{items.length}
              </button>
            ))}
          </div>
          <div className="next-match" aria-live="polite">
            <b>
              {noteName(target.note)} · {target.level} – {target.level + 5} dBFS ·{' '}
              {target.items.length === 1
                ? tr('한 사례', 'Single case', '1例')
                : tr('분포 P10 · P50 · P90', 'Distribution P10 · P50 · P90', '分布 P10・P50・P90')}
            </b>
            {(['volume', 'clarity', 'ring', 'air'] as const).map((k, i) => (
              <small key={k}>
                {['dBFS', tr('주기 명료도', 'Clarity', '明瞭度'), 'Ring', 'Air'][i]} ·{' '}
                {spread(target.items.map((x) => x[k]))
                  .map((v) => v.toFixed(3))
                  .join(' · ') || '—'}
              </small>
            ))}
          </div>
          <small>
            {tr(
              '모음은 해당 시각의 가사 기준입니다. ?는 임시 분할입니다.',
              'Vowels follow timed lyrics. ? means draft timing.',
              '母音は歌詞から。? は仮分割。',
            )}
          </small>
          {target.items.map((x, i) => (
            <div className="tool-line" key={x.take.id + i}>
              <b>
                {x.vowel} · {x.take.title} · {new Date(x.take.created).toLocaleString()}
              </b>
              {listen(x.take, cut(x.r, 0.08), '▶ ' + span(x.r) + ' #' + (i + 1))}
            </div>
          ))}
        </>
      )}
    </>
  )
}
function SpectrumPanel({
  track,
  r,
  n,
  high,
  set,
  locate,
}: {
  track: Track
  r: Segment
  n: number
  high: number
  set: (n: number) => void
  locate: (ratio: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current,
      ctx = el?.getContext('2d')
    if (!ctx || !el) return
    const { data, width, height } = heatmap(track, r, n, high, el.width, el.height)
    const img = ctx.createImageData(width, height)
    img.data.set(data)
    ctx.putImageData(img, 0, 0)
  }, [track, r[0], r[1], n, high])
  return (
    <div>
      <div className="tools">
        <small>
          {((1000 * n) / SR).toFixed(1)} ms · Δf {(SR / n).toFixed(1)} Hz
        </small>
        <Num title={n + ' · Hz ↑'} min={400} max={20000} value={high} set={set} />
        <button
          aria-label={n + ' · ' + tr('주파수 확대', 'Zoom in', '周波数を拡大')}
          disabled={high <= 400}
          onClick={() => set(Math.max(400, Math.round(high / 2)))}
        >
          ＋
        </button>
        <button
          aria-label={n + ' · ' + tr('주파수 축소', 'Zoom out', '周波数を縮小')}
          disabled={high >= 20000}
          onClick={() => set(Math.min(20000, high * 2))}
        >
          −
        </button>
      </div>
      <div style={{ position: 'relative', overflow: 'hidden' }}>
        <canvas
          aria-label={'FFT ' + n}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            locate((e.clientX - rect.left) / rect.width)
          }}
          width={540}
          height={150}
          ref={canvas}
          style={{ display: 'block', width: '100%', height: 'auto', cursor: 'crosshair' }}
        />
        <div
          data-time-marker=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            insetBlock: 0,
            width: 2,
            left: 'var(--time-position,0%)',
            background: '#fc8751',
            boxShadow: '0 0 0 1px #20223344',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  )
}
function Twin(p: ToolProps) {
  const { voice, guide } = context(p),
    { r, player } = p
  const [short, zoom] = useState(8000),
    [long, change] = useState(2800),
    [time, seek] = useState(0),
    [reference, check] = useState(false)
  const indicator = useRef<HTMLDivElement>(null)
  const track = (reference ? guide : voice) ?? guide ?? voice
  const name = 'FFT × 2'
  const locate = (ratio: number) => {
    player.stop()
    seek(clamp(ratio, 0, 1) * (r[1] - r[0]))
  }
  useEffect(() => {
    seek(0)
  }, [r[0], r[1]])
  const start = clamp(time, 0, Math.max(0, r[1] - r[0] - 0.05))
  useEffect(() => {
    let raf = 0
    const loop = () => {
      if (indicator.current)
        indicator.current.style.setProperty(
          '--time-position',
          100 * clamp((start + (player.playing === name ? player.elapsed() : 0)) / (r[1] - r[0]), 0, 1) + '%',
        )
      if (player.playing === name) raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [player.playing, start, r[0], r[1]])
  if (!track) return needVoice()
  if (r[1] - r[0] > 30)
    return (
      <button onClick={() => p.select([r[0], r[0] + 10])}>
        {tr('첫 10초 확대', 'Zoom to first 10 seconds', '先頭10秒を拡大')}
      </button>
    )
  return (
    <>
      {voice && guide && (
        <Check
          title={tr('가이드 보기', 'Guide', 'ガイド')}
          value={reference}
          set={(v) => {
            player.stop()
            check(v)
          }}
        />
      )}
      <small>
        Hann · −96 – 0 dBFS · {tr('한 열', 'Column', '1列')} {(((r[1] - r[0]) * 1000) / 540).toFixed(2)} ms
      </small>
      <div ref={indicator}>
        <SpectrumPanel track={track} r={r} n={512} high={short} set={zoom} locate={locate} />
        <SpectrumPanel track={track} r={r} n={8192} high={long} set={change} locate={locate} />
      </div>
      <small>
        {tr(
          '그래프를 눌러 재생 시작점을 고르세요.',
          'Tap either graph to set the start.',
          'どちらの図でも再生位置を選べます。',
        )}
      </small>
      <label>
        {span([r[0] + start, r[1]])}
        <input
          type="range"
          min={0}
          aria-label={tr('두 창 재생 시작점', 'Shared playback start', '共通の再生開始位置')}
          max={Math.max(0, r[1] - r[0] - 0.05)}
          step={0.002}
          value={start}
          onChange={(e) => {
            player.stop()
            seek(+e.target.value)
          }}
        />
      </label>
      <button onClick={() => player.play(name, [track], [r[0] + start, r[1]])}>
        {player.playing === name ? '■' : '▶'} {tr('두 창 함께 듣기', 'Listen along', '2画面で聴く')}
      </button>
    </>
  )
}
function Vowels(p: ToolProps) {
  const { listen } = context(p)
  const [pitch, change] = useState(170),
    [one, f1] = useState(760),
    [two, f2] = useState(1200),
    [tilt, slope] = useState(6)
  const [anchor, hold] = useState([pitch, one, two, tilt])
  const sync = (a: number[]) => {
    change(a[0])
    f1(a[1])
    f2(a[2])
    slope(a[3])
  }
  const samples = useMemo(
    () => [virtual(anchor[0], anchor[1], anchor[2], anchor[3]), virtual(pitch, one, two, tilt)],
    [anchor, pitch, one, two, tilt],
  )
  return (
    <>
      <p>
        {tr(
          '가상 음원과 공명 두 개를 바꿔 듣는 교육용 합성입니다. 실제 입 모양을 추정하거나 녹음으로 저장하지 않습니다.',
          'Synthetic teaching model with two independent resonances. No anatomy inferred, no recording saved.',
          '二つの共鳴を調整する教育用合成。身体形状を推定せず、録音は保存しません。',
        )}
      </p>
      <div className="tools">
        {examplesVowel.map(([v, a, b]) => (
          <button
            key={v}
            onClick={() => {
              f1(a)
              f2(b)
            }}
            aria-pressed={one === a && two === b}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="fields">
        <Num title="F0 (Hz)" value={pitch} set={change} min={60} max={990} />
        <Num title="dB/oct" value={tilt} set={slope} min={1} max={24} />
        <Num title="F1 (Hz)" value={one} set={f1} min={150} max={Math.min(1400, two - 100)} />
        <Num title="F2 (Hz)" value={two} set={f2} min={one + 100} max={4100} />
      </div>
      <Plot
        lines={samples.map((samples) => bins({ samples, start: 0, frames: [] }, 0.7, 4096, 4400))}
        range={[0, 4400]}
        gap={12}
        marks={[one, two]}
        description="A / B · Hz"
        bounds={[-96, 0]}
      />
      <small>
        A · {anchor.slice(0, 3).join(' / ')} Hz · {anchor[3]} dB/oct
        <br />B · {pitch} / {one} / {two} Hz · {tilt} dB/oct
      </small>
      <div className="tools">
        {listen(samples[0], p.r, '▶ A')}
        {listen(samples[1], p.r, '▶ B')}
        <button onClick={() => hold([pitch, one, two, tilt])}>B → A</button>
        <button onClick={() => sync(anchor)}>↶ A</button>
      </div>
    </>
  )
}
function Tiers(p: ToolProps) {
  const { s, r } = p,
    { song, c, b, take, listen, voice, guide } = context(p)
  const [author, name] = useState(''),
    [text, write] = useState(''),
    [indices, choose] = useState<number[]>([]),
    [imports, review] = useState<Tier[]>([]),
    [checked, select] = useState<number[]>([]),
    [message, info] = useState('')
  const saved = b.grids?.find((g) => g.source === song.uid)
  const duration = s.duration
  const base = useMemo(
    () =>
      duration > 0
        ? saved
          ? scaleGrid(saved.grid, 1 / c.tempo)
          : fromLyrics(song.lyrics?.cues ?? [], duration)
        : undefined,
    [saved, duration, song.lyrics, c.tempo],
  )
  if (!base || !song.uid) return needGuide()
  const toggle = (list: number[], i: number) =>
    list.includes(i) ? list.filter((v) => v !== i) : [...list, i]
  const more = imports.filter((_, i) => checked.includes(i))
  const merge = (tiers: Tier[]) => {
    try {
      const { grid, duplicates, conflicts } = combineTiers(base, tiers)
      if (
        c.update({
          grids: [
            ...(b.grids ?? []).filter((g) => g.source !== song.uid),
            { source: song.uid!, grid: scaleGrid(grid, c.tempo) },
          ],
        })
      ) {
        info(
          tr('추가', 'Added', '追加') +
            ' ' +
            (tiers.length - duplicates) +
            ' · ' +
            tr('같은 이름을 분리', 'Split names', '同名を分離') +
            ' ' +
            conflicts +
            ' · ' +
            tr('중복', 'Identical', '重複') +
            ' ' +
            duplicates,
        )
        review([])
        select([])
        write('')
      }
    } catch {
      info(
        tr(
          '곡 길이와 주석 시각을 확인하세요.',
          'Check song duration and annotation times.',
          '曲の長さと注釈時刻を確認。',
        ),
      )
    }
  }
  const view = (t: Tier, i: number, incoming = false) => {
    const list = incoming ? checked : indices,
      act = incoming ? select : choose
    const all = t.items.filter((x) => x.text)
    const rows = all.filter((x) => x.a < r[1] && (x.b > r[0] || x.a === r[0]))
    const display = !incoming && defaultTiers[i] === t.name ? term(t.name) : t.name
    return (
      <div key={i} className="tool-line">
        <Check
          title={
            display +
            ' · ' +
            rows.length +
            ' / ' +
            all.length +
            (incoming && base.tiers.some((v) => v.name === t.name) ? ' ⧉' : '')
          }
          value={list.includes(i)}
          set={() => act(toggle(list, i))}
        />
        {rows.slice(0, 50).map(({ a, b, text }, i) => (
          <small key={i}>
            {seconds(a, true)} · {text}{' '}
            {listen(voice ?? guide, cut([a, b], 0.2), '▶ ' + display + ' · ' + span([a, b]))}
          </small>
        ))}
      </div>
    )
  }
  const download = () => {
    try {
      const grid = gridSubset(base, indices)
      void saveFile('Stvorhy.TextGrid', new TextEncoder().encode(formatGrid(grid)), 'text/plain').catch(
        s.error,
      )
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <>
      <p>
        {tr(
          '같은 시각의 다른 의견은 별도 층에 남습니다. 내보낼 층을 직접 고르세요. 파일에는 선택한 층의 전체 시간이 포함됩니다.',
          'Conflicting opinions stay in separate tiers. Export includes full times of checked tiers only.',
          '同じ時刻の意見を別層で保持。選択層の全時間のみ出力。',
        )}
      </p>
      <div className="fields">
        <Field
          title={tr('평가자·층 이름', 'Reviewer or tier name', '評価者・層名')}
          value={author}
          set={name}
        />
        <Field title={tr('현재 구간 주석', 'Annotation here', '区間注釈')} value={text} set={write} />
      </div>
      <button
        disabled={!author.trim() || !text.trim()}
        onClick={() =>
          merge([
            {
              name: author.trim(),
              kind: 'IntervalTier',
              domain: base.domain,
              items: [{ a: r[0], b: r[1], text: text.trim() }],
            },
          ])
        }
      >
        + {span(r)}
      </button>
      <div className="tools">
        <button
          onClick={() => {
            const layers = songTiers(song, b.entries ?? [], take, b.criteria?.[song.uid!], c.tempo)
            review(layers)
            info(
              layers.length
                ? ''
                : tr(
                    '이 곡에 불러올 주석이 없습니다.',
                    'No annotations on this song.',
                    'この曲に読み込める注釈はありません。',
                  ),
            )
            select([])
          }}
        >
          {tr(
            '모라·음표·기법·숨표 불러오기',
            'Load mora, notes, techniques & breaths',
            'モーラ・音符・技法・ブレスを取得',
          )}
        </button>
        <button
          disabled={!take?.notes?.length}
          onClick={() => {
            info('')
            review(
              lanes({
                name: tr('개인 메모', 'Private notes', '個人メモ'),
                kind: 'TextTier',
                domain: base.domain,
                items: take!.notes.map((v) => ({ a: v.t, b: v.t, text: v.text })),
              }),
            )
            select([])
          }}
        >
          {tr('개인 메모 검토', 'Review private notes', '個人メモ確認')}
        </button>
      </div>
      <label>
        TextGrid
        <input
          type="file"
          accept=".TextGrid,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            e.target.value = ''
            review([])
            select([])
            info('')
            try {
              if (f.size > 8 * 1024 * 1024) throw Error()
              const g = parseGrid(new Uint8Array(await f.arrayBuffer()))
              review(g.tiers)
            } catch {
              info(
                tr(
                  'TextGrid 형식과 크기를 확인하세요.',
                  'Check TextGrid and size.',
                  'TextGridの形式とサイズを確認。',
                ),
              )
            }
          }}
        />
      </label>
      <small>
        {tr(
          '주석 수는 선택 구간 / 전체 순서로 표시합니다. 각 층에서 앞 50개까지 미리 듣습니다.',
          'Counts show selection / total. Preview up to 50 per tier.',
          '選択区間 / 全体の件数。各層の先頭50件まで試聴できます。',
        )}
      </small>
      {!!imports.length && (
        <div className="next-match">
          <b>{tr('합칠 층 선택 · ⧉ 같은 이름', 'Merge selected · ⧉ same name', '統合層を選択・⧉ 同名')}</b>
          {imports.map((v, i) => view(v, i, true))}
          <button disabled={!more.length} onClick={() => merge(more)}>
            {tr('선택 층 합치기', 'Merge selected', '選択層を統合')}
          </button>
        </div>
      )}
      <p role="status">{message}</p>
      <h4>{tr('내보낼 층', 'Export tiers', '出力する層')}</h4>
      {base.tiers.map((t, i) => view(t, i))}
      <button disabled={!indices.length} onClick={download}>
        ↓ TextGrid · {indices.length}
      </button>
    </>
  )
}
export default function Analyze(p: ToolProps) {
  const Panel = (
    {
      N063: CompareDetector,
      N064: Octave,
      N065: Confidence,
      N066: CompareMicro,
      N067: Formants,
      N068: AcousticMap,
      N069: Twin,
      N070: Vowels,
      N071: Tiers,
    } as Record<string, (p: ToolProps) => React.ReactNode>
  )[p.id]
  return <Panel {...p} />
}
