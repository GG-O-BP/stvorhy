import { NoteCount } from './Count.tsx'
import { useState, useEffect, useMemo } from 'react'
import { midi, noteName, type Frame } from '../../audio/core.ts'
import { drillIndex } from '../../audio/exercises.ts'
import { ui } from '../../i18n/index.ts'
import { corrected } from '../analysis.ts'
import {
  standard,
  taskCriteria,
  criteriaAtTempo,
  type Criteria,
  type Reason,
  differences,
} from '../criteria.ts'
import { Num } from '../fields.tsx'
import { adapt, evaluate } from '../performance.ts'
import { tr } from './catalog.ts'
import { changes, crossCheck } from './pitch.ts'
import {
  context,
  Choose,
  cut,
  date,
  needVoice,
  needGuide,
  signed,
  span,
  Trace,
  type ToolProps,
} from './shared.tsx'

const remedies: Record<Reason, string> = {
  mix: '여러 목소리 · 독창 트랙 선택|Mixed voices · select solo|混声・独唱を選択',
  leak: '누음 의심 · 헤드폰으로 확인|Possible bleed · check headphones|音漏れ候補・ヘッドホンで確認',
  clipped: '포화 · 입력 게인 낮추기|Clipping · lower gain|飽和・ゲインを下げる',
  short: '짧은 유성부 · 앞뒤 포함하기|Too short · widen range|短い有声音・区間を広げる',
  silence: '무음 · 입력 장치 확인|Silence · check input|無音・入力を確認',
  gap: '신호 단절 · 연결 확인|Signal gap · check connection|信号欠落・接続を確認',
  latency: '지연 미확인 · 진입 보류|Check latency for timing|遅延未確認・入りは保留',
  uncertain: '음표 미대응 · 경계 확인|Unpaired · check boundary|未対応・境界を確認',
}
import { spots } from './safety.ts'
import { label } from './catalog.ts'
export const terms: Record<string, string> = {
  key: '키',
  backingKey: '반주 키',
  bed: '반주 버전',
  cents: '미세 조율',
  rate: '정렬 배율',
  tempo: '속도',
  a4: '기준음',
  device: '마이크',
  input: '입력 환경',
  gate: '게이트',
  latency: '지연',
  checked: '지연 확인',
  guide: '가이드 크기',
  backing: '반주 크기',
  support: '가이드 지원',
  aid: '보조',
  instruction: '과제 지시',
  part: '성부',
  layer: '겹침',
  mixLevel: '혼합 레벨',
  range: '구간',
  offset: '정렬',
  edits: '수정',
  source: '곡·역할',
  freeTime: '자유 박자',
  criteria: '평가 기준',
  intent: '목표',
  mixed: '혼합',
  speech: '낭독',
  plan: '숨 계획',
  unknown: '미상',
}
export function Conditions(p: ToolProps) {
  const { take, c, listen } = context(p),
    x = take?.conditions
  if (!take) return needVoice()
  const rows = c.records
    .filter((v) => v.source === take.source && v.id !== take.id)
    .map((v) => ({ v, d: differences(v, take) }))
    .sort((a, b) => a.d.length - b.d.length)
  const show = (v: typeof x) =>
    v
      ? [
          v.key,
          v.backing ? (v.backingKey ?? '?') : '–',
          v.tempo + '×',
          v.device || '–',
          v.support ?? '?',
          v.cents == null ? '?' : v.cents + ' ct',
          v.rate ?? '?',
        ].join(' · ')
      : '?'
  return (
    <>
      <p>
        {tr(
          '키 · 반주 키 · 속도 · 장치 · 지원 · 조율 · 배율',
          'Key · backing key · speed · device · support · cents · rate',
          'キー・伴奏キー・速度・機器・補助・調律・倍率',
        )}
      </p>
      <b>{show(x)}</b>
      {(!x || x.bed == null || !x.input) && (
        <p>{tr('이전 기록 · 일부 조건 미상', 'Some conditions unknown', '一部の条件が不明')}</p>
      )}
      <p>
        {tr(
          '다른 조건은 참고 청취만 가능합니다.',
          'Different conditions are for listening only.',
          '条件の違う音は試聴のみです。',
        )}
      </p>
      {!rows.length && (
        <p>
          {tr(
            '같은 곡을 한 번 더 녹음하세요.',
            'Record the same song again.',
            '同じ曲をもう一度録音してください。',
          )}
        </p>
      )}
      {rows.map(({ v, d }) => (
        <div className="tool-line" key={v.id}>
          <strong>
            {date(v.created)} ·{' '}
            {d.length
              ? d.map((k) => tr(terms[k] ?? k, k, k)).join(' / ')
              : tr('같은 조건', 'Same conditions', '同じ条件')}
          </strong>
          {show(v.conditions)}
          {listen(v, v.conditions?.range ?? [0, v.seconds], '▶ ' + new Date(v.created).toLocaleTimeString())}
        </div>
      ))}
    </>
  )
}
function Revisions(p: ToolProps) {
  const { s, r, id } = p,
    { voice, take, listen } = context(p)
  const [other, set] = useState<Frame[]>(),
    [busy, wait] = useState(false)
  const ctrl = useMemo(() => new AbortController(), [voice, r[0], r[1]])
  useEffect(() => {
    set(undefined)
    wait(false)
    return () => ctrl.abort()
  }, [ctrl])
  if (!voice) return needVoice()
  const old = voice.originalFrames ?? voice.priorFrames ?? voice.frames,
    preview = old.map((f) => ({ ...f, hz: f.preview ?? f.hz }))
  const manual = corrected(voice.frames, take?.edits ?? [], false, s.prefs.a4)
  const cross = id === 'A08'
  const lines = cross ? [manual, other ?? manual] : [preview, old, voice.frames, manual]
  const diff = changes(lines, r)
  return (
    <>
      {cross ? (
        <>
          <p>
            {tr(
              '현재 추정과 별도의 파형 주기 추정(NSDF)을 비교합니다. 일치는 후보의 근거입니다.',
              'Independent NSDF estimate. Agreement is evidence only.',
              '独立したNSDF推定。一致も参考値です。',
            )}
          </p>
          <button
            disabled={busy}
            onClick={() => {
              wait(true)
              void crossCheck(voice, r, s.prefs.gate, ctrl.signal)
                .then(set)
                .catch((e) => {
                  if (!ctrl.signal.aborted) s.error(e)
                })
                .finally(() => {
                  if (!ctrl.signal.aborted) wait(false)
                })
            }}
          >
            {busy ? '…' : tr('이 구간 다시 검출', 'Cross-check selection', '区間を再検出')}
          </button>
        </>
      ) : (
        <>
          <p>
            {tr(
              '빠른 추정 · 지연 보정 · 정밀 · 수동 경계 순서입니다. 없는 단계는 직전 값으로 겹칩니다.',
              'Preview · delayed · precise · manual. Missing stages repeat the previous trace.',
              '速報・遅延・精密・手動。未取得は直前の線です。',
            )}
          </p>
          <div className="tools">
            <button onClick={() => s.reanalyze()}>{ui('기기에서 정밀 재분석')}</button>
            {voice.priorFrames && (
              <button
                onClick={async () => {
                  const a = voice.frames
                  voice.frames = voice.priorFrames!
                  voice.priorFrames = a
                  ;[voice.engine, voice.priorEngine] = [voice.priorEngine, voice.engine]
                  if (take) await s.save(true)
                  s.emit()
                }}
              >
                {tr('이전 분석과 교체', 'Swap with previous', '前の解析と交換')}
              </button>
            )}
          </div>
        </>
      )}
      <Trace lines={lines} r={r} />
      {(!cross || other) && (
        <strong>
          {diff.length} {tr('곳 차이', 'differences', 'か所の違い')}
        </strong>
      )}
      {diff.map((row) => (
        <div className="tool-line" key={row.range[0]}>
          {span(row.range)} ·{' '}
          {label(
            {
              octave: '옥타브|Octave|オクターブ',
              missing: '검출 공백|Gap|欠落',
              pitch: '음높이|Pitch|音高',
              boundary: '경계|Boundary|境界',
            }[row.kind],
          )}
          <b>
            {row.values.map((h) => (h ? noteName(midi(h)) + ' ' + Math.round(h) + ' Hz' : '—')).join(' → ')}
          </b>
          <div className="tools">
            {listen(voice, cut(row.range, 0.3))}
            {row.values.map(
              (hz, i) =>
                hz > 0 && (
                  <button key={i} onClick={() => void s.coach.tones([midi(hz, s.prefs.a4)])}>
                    ♪ {i + 1}
                  </button>
                ),
            )}
          </div>
        </div>
      ))}
    </>
  )
}
export function Assessment(p: ToolProps) {
  const { s, r, id } = p,
    { b, voice, song, guide, c, take, go, listen } = context(p)
  const key = song.uid ?? '',
    drill = drillIndex(song)
  const preview = id === 'A04' || id === 'A05'
  const spec = preview
    ? criteriaAtTempo({ ...standard, ...(b.criteria?.[key] ?? take?.conditions?.criteria), drill }, c.tempo)
    : taskCriteria(take?.conditions)
  const [reference, setReference] = useState(false)
  const patch = (v: Partial<Criteria>) =>
    c.update({ criteria: { ...b.criteria, [key]: criteriaAtTempo({ ...spec, ...v }, c.tempo) } })
  const [type, choose] = useState<'rise' | 'fall' | 'turn'>('rise')
  const x = take?.conditions,
    a = x?.a4 ?? s.prefs.a4,
    e = take?.edits ?? []
  const bleed = useMemo(
    () =>
      id === 'A06' && voice && song.backing && x?.backing
        ? spots(voice, r, song.backing, s.offset).filter((v) => v.kind === 'bleed')
        : [],
    [id, voice, song.backing, x, s.offset, r[0], r[1]],
  )
  const result = useMemo(
    () =>
      voice && guide
        ? evaluate(
            corrected(
              bleed.length
                ? voice.frames.map((f) =>
                    bleed.some((v) => f.t >= v.range[0] && f.t < v.range[1]) ? { ...f, leak: true } : f,
                  )
                : voice.frames,
              e,
              false,
              a,
            ),
            corrected(guide.frames, e, true, a),
            id === 'A05' ? c.range : r,
            x ? { ...x, criteria: spec } : undefined,
            e,
          )
        : undefined,
    [voice?.frames, guide?.frames, take, take?.edits, b.criteria, r[0], r[1], id, bleed],
  )
  if (id === 'A01') return <Conditions {...p} />
  if (id === 'A07' || id === 'A08') return <Revisions {...p} />
  if (id === 'A02') {
    const plan = adapt({ ...b, focus: drill < 0 ? b.focus : drill }, c.records, s.prefs.bpm)
    return (
      <>
        <div className="tool-callout">
          <strong>{plan.bpm} BPM</strong>
          {plan.message}
        </div>
        {go('A04')}
        <button onClick={() => c.show('훈련')}>{tr('훈련으로', 'Training', '練習へ')}</button>
      </>
    )
  }
  if (!guide) return needGuide()
  const m = result?.summary.assessment
  const types: [string, string][] = [
    ['rise', tr('끌어올림', 'Scoop', 'しゃくり')],
    ['fall', tr('흘려 내림', 'Fall', 'フォール')],
    ['turn', tr('꾸밈음', 'Ornament', '装飾音')],
  ]
  const original = take?.observation?.assessment
  return (
    <>
      {id === 'A04' && (
        <>
          <p>
            {tr(
              '이 곡의 다음 녹음부터 적용합니다. 아래는 선택 구간 미리보기입니다.',
              'Applies to future takes of this song. Preview below.',
              '次の録音から適用。下は試算です。',
            )}
          </p>
          <div className="fields">
            <Choose
              name={tr('기준', 'Mode', '基準')}
              value={spec.mode}
              set={(mode) => patch({ mode: mode as Criteria['mode'] })}
              items={[
                ['both', tr('음정과 리듬', 'Pitch and rhythm', '音程とリズム')],
                ['pitch', tr('음정만', 'Pitch only', '音程のみ')],
                ['rhythm', tr('리듬만', 'Rhythm only', 'リズムのみ')],
              ]}
            />
            {(['cents', 'entry', 'length'] as const).map((key, i) => (
              <Num
                key={key}
                title={label(
                  ['음정 ct|Pitch ct|音程 ct', '진입 ms|Onset ms|入り ms', '길이 ms|Length ms|長さ ms'][i],
                )}
                value={spec[key]}
                min={5}
                max={i ? 1000 : 200}
                set={(v) => patch({ [key]: v })}
              />
            ))}
          </div>
        </>
      )}
      {id === 'A05' && (
        <>
          <Choose
            name={tr('표현', 'Expression', '表現')}
            items={types}
            value={type}
            set={(k) => choose(k as typeof type)}
          />
          <button
            disabled={!key}
            onClick={() => patch({ expression: [...(spec.expression ?? []), { range: r, type }] })}
          >
            {span(r)} +
          </button>
          {spec.expression?.map((e, i) => (
            <button key={i} onClick={() => patch({ expression: spec.expression?.filter((_, j) => i !== j) })}>
              {types.find((t) => t[0] === e.type)?.[1]} {span(e.range)} ×
            </button>
          ))}
          <Trace r={c.range} lines={[guide.frames, voice?.frames]} />
        </>
      )}
      {drill === 5 && (
        <button onClick={() => patch({ vibrato: spec.vibrato ? undefined : r })}>
          {tr('진동 구간', 'Vibrato window', '振動区間')} {span(spec.vibrato ?? r)} {spec.vibrato ? '×' : '+'}
        </button>
      )}
      {!voice ? (
        needVoice()
      ) : x?.mixed ? (
        <p>{label(remedies.mix)}</p>
      ) : (
        <>
          {m && (
            <div className="tool-callout">
              <small>
                {label(
                  {
                    both: '음정·박자|Pitch & timing|音程と拍',
                    pitch: '음정|Pitch|音程',
                    rhythm: '리듬|Rhythm|リズム',
                    landing: '도약 착지|Landing|跳躍',
                    swell: '음 안의 강약|Swell|強弱',
                    sustain: '길이와 끝 이동|Sustain|持続',
                    vibrato: '비브라토|Vibrato|ビブラート',
                  }[m.basis],
                )}
              </small>
              <NoteCount score={m} />
              <strong>
                {m.reason
                  ? label(
                      {
                        latency: remedies.latency,
                        input: '판정 보류 · 입력 확인|Check input|入力確認',
                        samples: '다시 측정하세요|Measure again|再測定',
                        expression: '중심 구간 부족|No centre|中心区間不足',
                      }[m.reason],
                    )
                  : m.pass + '%'}
              </strong>
              {!!m.total && (
                <>
                  ↑ {m.high}/{m.total}　↓ {m.low}/{m.total}　{signed(m.signed, ' ct')}
                </>
              )}
            </div>
          )}
          {preview && original && (
            <p>
              {tr('녹음 당시', 'At recording', '録音時')} {original.pass ?? '—'}
              {original.pass != null ? '%' : ''} · {x?.criteria?.cents} ct / {x?.criteria?.entry} ms /{' '}
              {x?.criteria?.length} ms
            </p>
          )}
          {m && (spec.mode !== 'both' || m.basis === 'rhythm') && (
            <button aria-pressed={reference} onClick={() => setReference(!reference)}>
              {tr('참고 지표 표시', 'Show extra measures', '参考値を表示')}
            </button>
          )}
          {result?.notes.map(({ number, goal, row, reasons }) => (
            <div className="tool-line" key={number}>
              <strong>
                {number} · {noteName(goal.pitch)} {m?.basis !== 'rhythm' && signed(row?.center, ' ct')}{' '}
                {(reference || spec.mode !== 'pitch') && signed(row?.onset, ' ms')}
                {m?.missing?.includes(number) && <> · {tr('미확인', 'Unverified', '未確認')}</>}
              </strong>
              {row && reference && m?.basis === 'rhythm' && (
                <small>
                  {tr('참고 음높이', 'Pitch reference', '音程参考値')} · {signed(row.center, ' ct')}
                </small>
              )}
              {row && m?.basis !== 'rhythm' && (
                <small>
                  {drill === 4
                    ? '↗↘ ' + signed(row.swell, ' dB')
                    : drill === 2
                      ? '↗ ' + signed(row.landing, ' ct')
                      : drill === 5
                        ? (row.vibrato?.rate.toFixed(1) ?? '—') +
                          ' Hz · ' +
                          (row.vibrato?.width.toFixed(0) ?? '—') +
                          ' ct'
                        : (spec.mode === 'pitch' && !reference
                            ? ''
                            : 'Δ ' + signed(row.duration, ' ms') + ' · ') +
                          '↘ ' +
                          signed(row.drift, ' ct')}{' '}
                  {row.expression != null ? ' ♫ ' + signed(row.expression, ' ct') : ''}
                </small>
              )}
              {reasons.map((k) => (
                <small key={k}>{label(remedies[k])}</small>
              ))}
              <div className="tools">
                {listen(voice, cut([goal.start, goal.end]))}
                {m?.missing?.includes(number) &&
                  listen(
                    guide,
                    cut([goal.start, goal.end]),
                    '♪ ' + number + ' ' + tr('목표 듣기', 'Target', '目標音'),
                  )}
                {reasons.length ? go('L01') : null}
              </div>
            </div>
          ))}
        </>
      )}
      <div className="tools">
        {id !== 'A04' && go('A04')}
        {go('B02')}
        {go('B01')}
        {go('B04')}
      </div>
    </>
  )
}
