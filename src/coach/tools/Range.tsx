import { useMemo, useState } from 'react'
import { clamp, midi, noteName, type Segment } from '../../audio/core.ts'
import { selectedFrames, voiced, percentile, transitions, recommend } from '../analysis.ts'
import { Field, Num, Check } from '../fields.tsx'
import { passages } from '../notes.ts'
import {
  context,
  cut,
  date,
  span,
  signed,
  History,
  Trace,
  needVoice,
  needGuide,
  Choose,
  type ToolProps,
} from './shared.tsx'
import { tr } from './catalog.ts'
import { useTakes, record } from './Next.tsx'
import { tessitura, vowelOf, layerKey, pitchHistory } from './range.ts'
function Trends(p: ToolProps) {
  const items = useTakes(p, true),
    { listen } = context(p)
  const [first, alter] = useState(false)
  const rows = useMemo(() => pitchHistory(items, first), [items, first])
  return (
    <>
      <p>
        {tr(
          '음과 진행 방향마다 한 테이크를 한 번 셉니다. 중심 · 끝 이동 · 폭 순입니다.',
          'One sample per pitch and direction per take. Centre, drift, spread.',
          '各録音の音高と方向ごとに1回集計。中心・末尾・幅。',
        )}
      </p>
      <Check
        title={tr('녹음마다 처음 나온 음만', 'First occurrence in each take', '各録音の最初のみ')}
        value={first}
        set={alter}
      />
      {rows.length === 0 && needVoice()}
      {rows.map((x) => (
        <details key={x.note + x.dir}>
          <summary>
            {noteName(x.note)} {x.dir} · {x.count}
            {tr('음', ' notes', '音')} / {x.rows.length}
            {tr('회', ' takes', '回')} · {signed(x.ct)} / {signed(x.drift)} / {signed(x.spread)} ct
          </summary>
          {x.rows.map((y) => (
            <div key={y.take.id}>
              <small>
                {date(y.take.created)} · {y.take.title} · {signed(y.ct)} ct (
                {Math.min(...y.notes.map((v) => v.ct))} ~ {Math.max(...y.notes.map((v) => v.ct))})
              </small>
              <div className="tools">
                {y.notes.map((n) => (
                  <span key={n.range[0]}>
                    {listen(y.take, cut(n.range), span(n.range) + ' · ' + signed(n.ct, ' ct'))}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </details>
      ))}
    </>
  )
}
export function Range(p: ToolProps) {
  const { s, id, r } = p,
    { c, b, voice, guide, take, song, logs, here, listen, add, go } = context(p)
  const [value, set] = useState(c.key),
    [text, write] = useState(''),
    [mark, choose] = useState('1'),
    [concert, change] = useState(false),
    [vowel, pick] = useState('あ')
  const [lo, hi] = b.comfort ?? [55, 72],
    a = s.prefs.a4
  const frames = selectedFrames(voice?.frames ?? [], r).filter((f) => voiced(f) && f.peak < -0.2)
  const pitch = Math.round(percentile(frames.map((f) => midi(f.hz, a)))),
    level = percentile(frames.map((f) => f.level))
  const points = logs.filter((e) => e.data === layerKey(take) && c.records.some((n) => n.id === e.take))
  const keyField = (
    <Num title={tr('비교할 키', 'Compare key', '比較キー')} value={value} min={-12} max={12} set={set} />
  )
  const band = (
    <div className="fields">
      {[lo, hi].map((v, i) => (
        <Num
          key={i}
          title={(i ? '↑ ' : '↓ ') + noteName(v)}
          value={v}
          min={i ? lo + 1 : 20}
          max={i ? 105 : hi - 1}
          set={(n) => c.update({ comfort: i ? [lo, n] : [n, hi] })}
        />
      ))}
    </div>
  )
  const levels = [tr('여리게', 'Soft', '弱く'), tr('보통', 'Medium', '普通'), tr('크게', 'Louder', '強く')]
  const track = (e: (typeof logs)[number]) => c.records.find((x) => x.id === e.take)
  if (id === 'D05') return <Trends {...p} />
  if (id === 'D01' || id === 'D06') {
    const map = id === 'D01',
      length = r[1] - r[0] >= 1 ? '≥1s' : '<1s'
    const rows = map ? points : points.filter((v) => v.tag === vowel && v.text === length)
    const ns = rows.flatMap((v) => (v.value == null ? [] : [v.value]))
    const bnd: Segment = ns.length ? [Math.min(...ns), Math.max(...ns)] : [lo, hi]
    const notes = Array.from(new Set([...ns, ...Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)])).sort(
      (a, b) => b - a,
    )
    const cues = song.lyrics?.cues ?? []
    return (
      <>
        <p>
          {tr(
            '편하게 재현한 소리만 남기세요. 같은 입력 환경의 칸만 보입니다. — 는 미측정입니다.',
            'Save comfortable examples only. Same setup only. — means unmeasured.',
            '楽に再現した声のみ。同じ入力条件を表示。— は未測定。',
          )}
        </p>
        {!voice ? (
          needVoice()
        ) : (
          <>
            <strong>
              {frames.length ? noteName(pitch) : '—'} · {signed(level, ' dBFS')} · {length}
            </strong>
            {map ? (
              <Choose
                name={tr('크기', 'Level', '大きさ')}
                value={mark}
                items={levels.map((v, i) => [String(i), v])}
                set={choose}
              />
            ) : (
              <Choose
                name={tr('모음', 'Vowel', '母音')}
                value={vowel}
                set={pick}
                items={Array.from('あいうえお', (v) => [v, v])}
              />
            )}
            <button
              disabled={!take || !!s.conditions?.mixed || frames.length < 6}
              onClick={() =>
                add({
                  tag: map ? mark : vowel,
                  text: map ? levels[+mark] : length,
                  value: pitch,
                  values: [level],
                  data: layerKey(take),
                })
              }
            >
              + {noteName(pitch)}
            </button>
          </>
        )}
        {map ? (
          <div className="range-grid">
            <b>♪</b>
            {levels.map((v) => (
              <small key={v}>{v}</small>
            ))}
            {notes.map((n) => (
              <div key={n}>
                <b>{noteName(n)}</b>
                {levels.map((_, i) => {
                  const cell = rows.filter((e) => e.value === n && e.tag === String(i))
                  return (
                    <section key={i}>
                      {cell.length
                        ? cell.map((e) => (
                            <div key={e.id}>
                              {listen(
                                track(e),
                                e.range,
                                (e.values?.[0]?.toFixed(1) ?? '—') + ' dBFS · ' + date(e.at),
                              )}
                            </div>
                          ))
                        : '—'}
                    </section>
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <>
            <p>
              {vowel} {length} ·{' '}
              {ns.length
                ? noteName(bnd[0]) + ' – ' + noteName(bnd[1])
                : tr(
                    '미측정 · 설정 음역으로 추정',
                    'Unmeasured · estimated from settings',
                    '未測定・設定から推定',
                  )}
            </p>
            {band}
            <Trace r={r} lines={[guide?.frames]} band={bnd} />
            {cues
              .filter((x) => vowelOf(x.spoken ?? x.kana ?? x.text) === vowel)
              .map((x, i) => {
                const g = guide?.frames.find((f) => f.t >= x.t && f.t < x.t + 0.3 && voiced(f))
                return g && midi(g.hz, a) >= bnd[1] - 1 ? (
                  <button key={i} onClick={() => p.select(cut([x.t, x.t + 0.5]))}>
                    {x.text} · {noteName(midi(g.hz, a))}
                  </button>
                ) : null
              })}
            <History p={p} rows={rows} />
          </>
        )}
        {go('L01')}
      </>
    )
  }
  if (id === 'D07') {
    const up = mark === '1'
    return (
      <>
        <div className="tools">
          <button aria-pressed={up} onClick={() => choose('1')}>
            ↗
          </button>
          <button aria-pressed={!up} onClick={() => choose('0')}>
            ↘
          </button>
        </div>
        {!voice ? (
          needVoice()
        ) : (
          <>
            <Trace lines={[undefined, voice.frames]} r={r} />
            {listen(voice)}
            <button
              disabled={!frames.length}
              onClick={() =>
                add({
                  tag: up ? '↗' : '↘',
                  text:
                    (b.teacher ? tr('강사', 'Teacher', '講師') : tr('본인', 'Self', '本人')) +
                    ' ' +
                    noteName(pitch),
                })
              }
            >
              + {noteName(pitch)}
            </button>
            <p>
              {tr('별도 음색 변화 후보 · 전환음 확정 아님', 'Timbre candidates only', '音色の変化候補のみ')}
            </p>
            {transitions(voice.frames, r).map((v) => (
              <div key={v.t}>{listen(voice, cut([v.t, v.t], 0.35))}</div>
            ))}
          </>
        )}
        <History p={p} rows={logs.filter((e) => e.tag === (up ? '↗' : '↘'))} />
      </>
    )
  }
  if (!guide) return needGuide()
  const target = selectedFrames(guide.frames, r),
    recommended = recommend(target, [lo, hi], a, c.key)?.key ?? c.key
  if (!target.some(voiced))
    return (
      <p>
        {tr(
          '이 구간에 확인할 목표 음이 없습니다.',
          'No target pitches here.',
          'この区間に目標音がありません。',
        )}
      </p>
    )
  const key = clamp(value, -12, 12),
    keys = Array.from(new Set([0, key, recommended, recommended - 1, recommended + 1])).filter(
      (k) => Math.abs(k) <= 12,
    )
  const changeKey = async (k: number) => {
    if (c.key !== k) await s.change(s.tempo, k - s.baseKey)
    return c.key === k
  }
  const stat = (k: number) => tessitura(target, r, k - c.key, hi - 2, a)
  if (id === 'D02')
    return (
      <>
        {band}
        {keyField}
        <p>
          {tr(
            '최빈음과 길이 · 상단 3음 이상 · 최장 연속 고음 · 가장 긴 쉼',
            'Mode and duration · upper 3 notes or higher · longest high · longest gap',
            '最頻音と時間・上3音以上・連続高音・最長休止',
          )}
        </p>
        {keys.map((k) => {
          const v = stat(k)
          return (
            <div key={k} className="tool-line">
              <b>
                {signed(k)} · {v.mode ? noteName(v.mode[0]) + ' ' + v.mode[1].toFixed(1) + 's' : '—'}
              </b>
              {[v.total, v.longest, v.gap].map((n) => n.toFixed(2) + 's').join(' · ')}
            </div>
          )
        })}
        {go('D04')}
      </>
    )
  if (id === 'D03') {
    const tag = concert ? '♫' : '♪',
      rows = here.filter((e) => e.tag === tag)
    const tested = rows.filter((e) => e.value === 1),
      best = tested[0]?.key ?? recommended
    const hard = rows.find((e) => e.key === best)?.value === 0
    return (
      <>
        <Check title={tr('공연용', 'Performance', '本番')} value={concert} set={change} />
        <div className="tool-callout">
          <strong>{signed(best)}</strong>
          {tested.length
            ? tr('편했다고 남긴 키', 'Marked comfortable', '楽と記録したキー')
            : tr('설정 음역 기준', 'Based on range', '設定音域から')}
        </div>
        {hard && (
          <p>
            {tr(
              '최근 힘들다고 표시했습니다. 대안',
              'Marked difficult. Alternative',
              '最近きついと記録。候補',
            )}{' '}
            {signed(best - 1)}
          </p>
        )}
        <Field title={tr('잘된 소절', 'Good phrase', '良いフレーズ')} value={text} set={write} />
        <div className="tools">
          {[tr('힘듦', 'Hard', 'きつい'), tr('편함', 'Comfortable', '楽')].map((v, i) => (
            <button
              key={i}
              onClick={() => add({ tag, text: v + ' ' + signed(c.key) + ' ' + text, value: i })}
            >
              {signed(c.key)} · {v}
            </button>
          ))}
        </div>
        {go('D04')}
        <History p={p} rows={rows} />
      </>
    )
  }
  if (id === 'D04') {
    const ref = stat(recommended)
    return (
      <>
        {band}
        <p>
          {tr(
            '추천 키와 이웃 키에서 위·아래 구절을 각각 녹음하세요.',
            'Try the high and low phrases in each key.',
            '各キーで高低両方を録音してください。',
          )}{' '}
          ♪ {signed(recommended)}
        </p>
        {keys.map((k) => (
          <div className="tools" key={k}>
            {[ref.up, ref.down].map((t, i) => {
              const rg: Segment = [Math.max(0, t - 1), Math.min(song.duration, t + 2)]
              const tag = (i ? '↓' : '↑') + signed(k)
              return (
                <button
                  key={i}
                  onClick={async () => {
                    if (await changeKey(k)) record(p, { tag }, {}, rg)
                  }}
                >
                  {tag} {span(rg)} {here.some((e) => e.tag === tag) ? '✓' : ''}
                </button>
              )
            })}
          </div>
        ))}
        <button onClick={() => void changeKey(0)}>{tr('원키 복원', 'Original key', '原キー')}</button>
        {go('D03')}
        <History p={p} rows={here} />
      </>
    )
  }
  const notes = passages(guide.frames, r)
  return (
    <>
      {band}
      {keyField}
      <p>
        {tr(
          '띠 밖은 편안함 미확인 · 미리 듣기 전 예상 위치',
          'Outside band unverified · visual preview',
          '帯の外は未確認・予測表示',
        )}
      </p>
      <Trace
        lines={[undefined, target.map((f) => ({ ...f, hz: f.hz * 2 ** ((key - c.key) / 12) }))]}
        r={r}
        band={[lo, hi]}
      />
      {notes
        .filter((n) => n.pitch + key - c.key > hi || n.pitch + key - c.key < lo)
        .map((n) => (
          <button key={n.start} onClick={() => p.select(cut([n.start, n.end]))}>
            {song.lyrics?.cues.filter((v) => v.t <= n.start + 0.06).at(-1)?.text} ·{' '}
            {noteName(n.pitch + key - c.key)} {n.start.toFixed(1)}s
          </button>
        ))}
      <button className="primary" onClick={() => void changeKey(key)}>
        {tr('키 적용', 'Apply key', 'キーを適用')}
      </button>
    </>
  )
}
