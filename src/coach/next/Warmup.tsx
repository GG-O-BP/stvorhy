import { Command } from '../../Command.tsx'
import { useState, useEffect, useMemo, useRef } from 'react'
import { type Segment, clamp, noteName, seconds } from '../../audio/core.ts'
import { read } from '../../history.ts'
import { Field, Num, Check } from '../fields.tsx'
import {
  context,
  span,
  cut,
  signed,
  date,
  Choose,
  History,
  needGuide,
  needVoice,
  type ToolProps,
} from '../tools/shared.tsx'
import { tr, label, title } from '../tools/catalog.ts'
import { amend, day, daysAfter } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { week } from '../tools/routine.ts'
import { pianoPlan } from '../piano.ts'
import { terms } from '../tools/Assessment.tsx'
import { term } from '../../i18n/index.ts'
import { matchedLevel, equalize } from '../tools/audio.ts'
import { excerpt } from '../listening.ts'
import { useRecording } from './UI.tsx'
import { changeCues, Undo } from './ReadingEditor.tsx'
import { regionCues } from '../tools/words.ts'
import { localDate } from './progress.ts'
import {
  setupDescription,
  readSetup,
  type ToolSetup,
  exerciseMode,
  compareWarmup,
  reflectPhrase,
  revisitCells,
  cellQuality,
  doubleScale,
  directionRows,
  directionWindow,
  activities,
  breathEdges,
} from './warmup.ts'
const names = {
  hum: '허밍|Hum|ハミング',
  tube: '빨대·튜브|Straw or tube|ストロー・チューブ',
  mask: '감쇠 마스크|Damping mask|防音マスク',
}
const toolName = (key: string) => label(names[key as keyof typeof names] ?? names.hum)
function Tools(p: ToolProps) {
  const { r, id } = p,
    { c, b, add, logs, go } = context(p)
  const settings = b.entries?.filter((e) => e.tool === 'N053' && Object.hasOwn(names, e.tag)) ?? []
  const last = settings[0]
  const current = logs.find((e) => e.take && e.take === p.s.current?.id)
  const [kind, pick] = useState(
    (id === 'N054' ? current?.tag : undefined) ?? last?.tag ?? (id === 'N054' ? 'tube' : 'hum'),
  )
  const [draft, update] = useState<Record<string, ToolSetup>>({})
  const saved = settings.find((e) => e.tag === kind)
  const details = draft[kind] ?? readSetup(kind, saved?.data)
  const { name, diameter, length, position, water } = details
  const edit = (value: Partial<ToolSetup>) => update({ ...draft, [kind]: { ...details, ...value } })
  const [choice, choose] = useState('timer'),
    [time, duration] = useState(20),
    [end, stop] = useState(0),
    [left, tick] = useState(0)
  const mode = exerciseMode(kind, choice)
  const setup = setupDescription(details) || (id === 'N054' ? saved?.text : undefined) || toolName(kind)
  const logSetup = { tag: kind, text: setup, data: JSON.stringify(details) }
  const selected = last?.tag === kind && last.data === logSetup.data
  const saveSetup = () => selected || !!add({ ...logSetup, take: undefined })
  const running = !!end
  useEffect(() => {
    if (!end) return
    const timer = setInterval(() => {
      const remain = Math.max(0, Math.ceil((end - performance.now()) / 1000))
      tick(remain)
      if (!remain) {
        clearInterval(timer)
        stop(0)
        add({ ...logSetup, author: 'timer', value: time, take: undefined })
      }
    }, 160)
    return () => clearInterval(timer)
  }, [end])
  return (
    <>
      <Choose
        name={tr('도구', 'Tool', '道具')}
        value={kind}
        set={(k) => {
          stop(0)
          pick(k)
        }}
        items={Object.keys(names).map((k) => [k, toolName(k)])}
      />
      {id === 'N053' ? (
        <>
          {kind !== 'hum' && (
            <>
              <small>
                {tr(
                  '아는 항목만 적으세요. 수치나 저항을 권장하지 않습니다.',
                  'Record known details only. No suggested settings.',
                  '分かる項目だけ記入。設定の推奨はありません。',
                )}
              </small>
              <div className="fields">
                <Field title={tr('도구 이름', 'Name', '名称')} value={name} set={(name) => edit({ name })} />
                {kind === 'tube' && (
                  <>
                    <Field
                      title={tr('구경 mm', 'Diameter mm', '内径 mm')}
                      value={diameter}
                      set={(diameter) => edit({ diameter })}
                    />
                    <Field
                      title={tr('길이 cm', 'Length cm', '長さ cm')}
                      value={length}
                      set={(length) => edit({ length })}
                    />
                    <Check
                      title={tr('물 사용', 'Water', '水を使用')}
                      value={water}
                      set={(water) => edit({ water })}
                    />
                  </>
                )}
                <Field
                  title={tr('조절 위치', 'Position', '調整位置')}
                  value={position}
                  set={(position) => edit({ position })}
                />
              </div>
            </>
          )}
          <div className="tools">
            <button disabled={selected || running} onClick={saveSetup}>
              {selected
                ? tr('설정 저장됨', 'Setup saved', '設定を保存済み')
                : tr('설정만 저장', 'Save setup', '設定のみ保存')}
            </button>
            <button
              disabled={running}
              onClick={() =>
                record(
                  p,
                  logSetup,
                  { intent: kind === 'hum' ? '기준음과 프레이즈' : '무성', instruction: setup },
                  r,
                )
              }
            >
              ● {toolName(kind)} {kind !== 'hum' && tr('관찰만', 'Observe only', '観察のみ')}
            </button>
            {['N054', 'N055'].map((key) => (
              <button
                key={key}
                disabled={running}
                onClick={() => {
                  if (saveSetup()) c.browse(key)
                }}
              >
                {!selected ? tr('저장 후 ', 'Save, then ', '保存して ') : ''}
                {title(key)} →
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <small>{setup}</small>
          <p>
            {tr(
              '기포와 감쇠를 잡음이나 실패로 처리하지 않습니다. 도구를 벗고 입력 크기를 다시 확인하세요.',
              'No noise removal or pitch failure from bubbles or damping. Recheck levels once removed.',
              '泡や減衰を雑音や失敗扱いしません。外して入力レベルを再確認。',
            )}
          </p>
          <Choose
            name={tr('기록 방식', 'Mode', '方法')}
            items={['timer', 'observe', 'compare'].map((k, i) => [
              k,
              label(
                [
                  '마이크 없이 타이머|Timer only|タイマーのみ',
                  '관찰 녹음|Observation only|観察録音',
                  '제거 후 비교|After removal|外して比較',
                ][i],
              ),
            ])}
            value={choice}
            set={(k) => {
              stop(0)
              choose(k)
            }}
          />
          {(choice === 'compare' || current?.author === 'observe') && (
            <div className="tools">
              {go('L01')}
              {go('N055')}
            </div>
          )}
          {mode !== 'timer' && (
            <button
              onClick={() =>
                record(
                  p,
                  {
                    ...logSetup,
                    author: choice,
                    text:
                      setup +
                      ' · ' +
                      (choice === 'observe'
                        ? tr('관찰', 'Observe', '観察')
                        : tr('제거 후', 'After removal', '外した後')),
                  },
                  { intent: choice === 'observe' ? '무성' : '따라 부르기' },
                  r,
                )
              }
            >
              ●{' '}
              {choice === 'observe'
                ? tr('평가 없이 기록', 'Record unscored', '採点なし')
                : tr('제거 후 녹음', 'Record after removal', '外して録音')}
            </button>
          )}
        </>
      )}
      {mode === 'timer' && (
        <div className="tools">
          {!running && (
            <Num
              title={tr('타이머 (초)', 'Timer (s)', 'タイマー (秒)')}
              min={1}
              max={900}
              value={time}
              set={duration}
            />
          )}
          <button
            onClick={() => {
              tick(time)
              stop(end ? 0 : performance.now() + 1000 * time)
            }}
          >
            {end ? '■ ' + seconds(left) : '▶ ' + tr('타이머만', 'Timer only', 'タイマーのみ')}
          </button>
        </div>
      )}
      {running && (
        <small role="status">
          {tr(
            '마이크 꺼짐 · 이 화면을 벗어나면 타이머가 멈춥니다.',
            'Mic off. Leaving stops the timer.',
            'マイクなし。画面を離れるとタイマーが止まります。',
          )}
        </small>
      )}
      <History p={p} rows={logs.filter((e) => e.tag === kind)}>
        {(e) =>
          id === 'N053' &&
          kind !== 'hum' &&
          e.data && (
            <button disabled={running} onClick={() => edit(readSetup(kind, e.data))}>
              {tr('이 설정 불러오기', 'Load this setup', 'この設定を使う')}
            </button>
          )
        }
      </History>
      {c.before && pendingExercise(p)?.id === 'N056' && (
        <button
          onClick={() => {
            const q = pendingExercise(p)?.range
            c.before?.()
            c.browse('N055', q ?? c.range)
          }}
        >
          {tr('원래 소절로 돌아가기', 'Return to phrase', '元の一節へ')}
        </button>
      )}
    </>
  )
}
function Pair(p: ToolProps) {
  const { s, r } = p,
    { guide, here, b, c, add, go, listen } = context(p)
  const [note, write] = useState(''),
    [a, pick] = useState(0),
    [clips, set] = useState<Float32Array[]>(),
    [diff, show] = useState<string[]>([]),
    [heard, mark] = useState(0),
    [busy, wait] = useState(false)
  const pre = here.find((e) => e.tag === 'before' && !e.done)
  const post = here.find((e) => e.tag === 'after' && pre && e.link === pre.id)
  const first = c.records.find((t) => t.id === pre?.take)
  const second = c.records.find((t) => t.id === post?.take)
  const feel = here.find((e) => post && e.link === post.id && e.tag === 'feel')
  const q: Segment = pre?.range ?? [r[0], Math.min(r[1], r[0] + 5)]
  const tool = b.entries?.find((e) => e.tool === 'N053')
  const vote = feel && here.find((e) => e.tag === '♡' && e.link === feel.id)
  const changed = pre && (pre.key !== c.key || pre.tempo !== c.tempo || q[1] > s.duration + 0.05 || !first)
  useEffect(() => {
    const playing = p.player.playing
    if (playing === '▶ A' || playing === '▶ B') mark((x) => x | (playing === '▶ A' ? 1 : 2))
  }, [p.player.playing])
  if (!guide)
    return (
      <>
        {needGuide()}
        {go('JP')}
      </>
    )
  const prepare = async () => {
    if (!first || !second || busy) return
    p.player.stop()
    wait(true)
    try {
      const [u, v] = await Promise.all([read(first.id), read(second.id)])
      if (
        !u?.student ||
        !v?.student ||
        s.coach.profile !== first.profile ||
        !c.records.some((t) => t.id === first.id) ||
        !c.records.some((t) => t.id === second.id)
      )
        return
      const results = compareWarmup(first, second, u.student, v.student)
      const x = excerpt(u.student, q),
        y = excerpt(v.student, q)
      const levels = x && y && matchedLevel([x, y])
      if (!levels) results.push('level')
      show(
        results.map((k) =>
          k === 'first'
            ? tr('시작음', 'Starting pitch', '開始音')
            : k === 'distance?'
              ? tr('거리 미기록', 'Distance unknown', '距離未記録')
              : k === 'level'
                ? tr('소리 부족', 'Too little sound', '音不足')
                : term(terms[k] ?? k),
        ),
      )
      if (x && y && levels) {
        mark(0)
        pick(crypto.getRandomValues(new Uint8Array(1))[0] % 2)
        set(equalize(x, y, levels))
      }
    } finally {
      wait(false)
    }
  }
  const distance = c.book.inputSetup?.distance
  return (
    <>
      {!pre && (
        <Num
          title={tr('시작 위치 (초)', 'Start (s)', '開始 (秒)')}
          min={0}
          max={Math.max(0.05, s.duration - 0.05)}
          value={r[0]}
          step={0.01}
          set={(n) => p.select([n, Math.min(n + 5, s.duration)])}
        />
      )}
      <small>
        {span(q)} ·{' '}
        {tr(
          '같은 구절을 5초 이내로, 같은 마이크와 거리',
          'Same phrase up to 5 s, same microphone and distance',
          '同じ5秒以内の一節・同じマイクと距離',
        )}
      </small>
      <div className="fields">
        <label>
          {tr('마이크 거리 (cm)', 'Mic distance (cm)', 'マイク距離 (cm)')}
          <input
            type="number"
            min={1}
            max={300}
            defaultValue={distance}
            onBlur={(e) => {
              const n = e.target.valueAsNumber
              if (Number.isFinite(n) && n >= 1 && n <= 300)
                c.update({ inputSetup: { ...c.book.inputSetup, distance: n } })
              else if (!e.target.value)
                c.update({ inputSetup: { ...c.book.inputSetup, distance: undefined } })
              else e.target.value = String(distance ?? '')
            }}
          />
        </label>
        {listen(guide, q)}
      </div>
      {pre && (changed || (post && !second)) && (
        <p role="status">
          {tr(
            '녹음과 현재 곡의 키·속도를 확인하거나 새 비교를 시작하세요.',
            'Check the recordings, key and speed or start a new pair.',
            '録音とキー・速度を確認するか、新しく比較してください。',
          )}
        </p>
      )}
      {!pre ? (
        <button
          disabled={q[1] - q[0] < 0.2}
          onClick={() =>
            record(
              p,
              { tag: 'before', text: tool?.text ?? '', data: tool?.data },
              { intent: '따라 부르기' },
              q,
            )
          }
        >
          ● {tr('준비 전', 'Before', '準備前')}
        </button>
      ) : !post ? (
        <div className="next-match">
          {tr(
            '편한 준비 운동을 마치고 같은 가사를 부르세요.',
            'Warm up as usual, then sing the same words.',
            'いつもの準備の後に同じ歌詞を歌う。',
          )}
          <div className="tools">
            <button onClick={() => c.browse('N053', q)}>{title('N053')} →</button>
            <button onClick={() => c.browse('N056', q)}>{title('N056')} →</button>
            <button
              disabled={changed}
              onClick={() =>
                record(
                  p,
                  { tag: 'after', link: pre.id, text: tool?.text ?? '', data: tool?.data },
                  { intent: '따라 부르기' },
                  q,
                )
              }
            >
              ● {tr('준비 후', 'After', '準備後')}
            </button>
          </div>
        </div>
      ) : !feel ? (
        <>
          <Field
            title={tr('먼저 체감을 기록하세요.', 'Record how it felt first', '先に体感を記録')}
            value={note}
            set={write}
          />
          <button
            disabled={!note.trim() || !first || !second || busy}
            onClick={() => {
              if (add({ tag: 'feel', text: note.trim(), link: post.id, range: q, take: undefined }))
                void prepare().catch(s.error)
            }}
          >
            {tr('기록하고 가려 듣기', 'Save to compare blind', '保存してブラインド試聴')}
          </button>
        </>
      ) : (
        <>
          {!clips && (
            <button disabled={!first || !second || busy} onClick={() => void prepare().catch(s.error)}>
              {tr('무작위로 배치', 'Shuffle A and B', 'A・Bをランダムに配置')}
            </button>
          )}
          {!!diff.length && (
            <p>
              {tr(
                '시작음·거리·조건을 확인하고 다시 비교하세요.',
                'Recheck onset, distance and setup before comparing.',
                '初音・距離・条件を再確認。',
              )}{' '}
              {diff.join(' · ')}
            </p>
          )}
          {clips && (
            <>
              <div className="tools">
                {listen(clips[a], q, '▶ A')}
                {listen(clips[1 - a], q, '▶ B')}
              </div>
              {!vote && !diff.length && (
                <small>
                  {tr(
                    'A와 B를 모두 들은 뒤 선호를 고르세요.',
                    'Listen to both before choosing.',
                    '両方聴いて選択してください。',
                  )}
                </small>
              )}
              {!vote &&
                !diff.length &&
                ['A', 'B', '≈'].map((k, i) => (
                  <button
                    key={k}
                    disabled={heard !== 3}
                    onClick={() =>
                      add({
                        tag: '♡',
                        link: feel.id,
                        text:
                          i === 2
                            ? '≈'
                            : i === a
                              ? tr('준비 전', 'Before', '準備前')
                              : tr('준비 후', 'After', '準備後'),
                        take: undefined,
                        range: q,
                        values: [a, i],
                      })
                    }
                  >
                    ♡ {k}
                  </button>
                ))}
              <small>
                {tr('이번 선호만 기록합니다.', 'Preference for this pair only.', 'この組の好みのみ。')}
              </small>
            </>
          )}
          {vote && (
            <div className="next-match">
              <b>♡ {vote.text}</b>
              <span>{feel.text}</span>
              <small>{post.text}</small>
              <div className="tools">
                {listen(first, q, tr('▶ 준비 전', '▶ Before', '▶ 準備前'))}
                {listen(second, q, tr('▶ 준비 후', '▶ After', '▶ 準備後'))}
              </div>
            </div>
          )}
        </>
      )}
      {pre && (
        <button
          disabled={busy}
          onClick={() => {
            p.player.stop()
            mark(0)
            amend(s, pre, { done: true })
            set(undefined)
            show([])
            write('')
          }}
        >
          {tr('새 비교 시작', 'Start a new pair', '新しい比較')}
        </button>
      )}
    </>
  )
}
type Origin = {
  id: string
  uid: string
  source?: string
  range: Segment
  band: Segment
  root: number
  bpm: number
  vowel: string
}
const warmups = new WeakMap<() => void, Origin>()
function pendingExercise(p: ToolProps) {
  const { c, song } = context(p)
  const source = c.before && warmups.get(c.before)
  return source?.uid === song.uid ? source : undefined
}
function Bounds({
  band: [lo, hi],
  set,
  within = [24, 96],
  mark = '',
}: {
  band: Segment
  set: (v: Segment) => void
  within?: Segment
  mark?: string
}) {
  const gap = mark ? 0 : 1
  return (
    <div className="fields">
      <Num
        title={mark + ' ' + tr('낮은 음', 'Low note', '下限音') + ' · ' + noteName(lo)}
        min={within[0]}
        max={hi - gap}
        value={lo}
        set={(n) => set([n, hi])}
      />
      <Num
        title={mark + ' ' + tr('높은 음', 'High note', '上限音') + ' · ' + noteName(hi)}
        min={lo + gap}
        max={within[1]}
        value={hi}
        set={(n) => set([lo, n])}
      />
    </div>
  )
}
const vowelList = Array.from('あいうえお', (v) => [v, v] as [string, string])
function DirectionPlot({ history }: { history: ReturnType<typeof directionRows> }) {
  const entries = history.flatMap((x) => x.rows)
  if (!entries.length) return null
  const days = [...new Set(entries.map((e) => localDate(e.at)))].sort().reverse().slice(0, 10)
  let low = 128,
    high = 0
  for (const e of entries) {
    low = Math.min(low, e.values![0])
    high = Math.max(high, e.values![1])
  }
  const x = (n: number) => 84 + (218 * (n - low)) / Math.max(1, high - low)
  return (
    <figure className="warm-shifts">
      <figcaption>
        {tr(
          '같은 모음과 속도 · 최근 10일의 기록',
          'Same vowel and speed · last 10 logged days',
          '同じ母音と速度・直近10日分',
        )}
      </figcaption>
      <svg
        role="img"
        aria-label={tr('양방향 기록', 'Shift history', '上下行の記録')}
        viewBox={'0 0 320 ' + (34 + days.length * 34)}
      >
        {[...new Set([low, high])].map((n) => (
          <g key={n}>
            <text x={x(n)} y="15" fontSize={12} textAnchor="middle">
              {noteName(n)}
            </text>
            <path d={'M' + x(n) + ' 20v' + 34 * days.length} stroke="#a0b7ae" />
          </g>
        ))}
        {days.map((d, i) => (
          <g key={d} transform={'translate(0 ' + (34 * i + 35) + ')'}>
            <text x={1} y={4} fontSize={11}>
              {d.slice(2)}
            </text>
            {history.map(({ tag, rows }, j) => (
              <g key={tag} transform={'translate(0 ' + (j ? 6 : -6) + ')'}>
                <text x="61" y={4} fontSize={12}>
                  {j ? '↘' : '↗'}
                </text>
                {rows
                  .filter((e) => localDate(e.at) === d)
                  .map((e) => {
                    const [a, b] = e.values!
                    const colour = j ? '#724187' : '#0c6954'
                    return (
                      <g key={e.id}>
                        <title>{d + ' ' + (j ? '↘ ' : '↗ ') + noteName(a) + '–' + noteName(b)}</title>
                        <line
                          x1={x(a)}
                          x2={x(b)}
                          y1="0"
                          y2="0"
                          stroke={colour}
                          strokeWidth="4"
                          strokeDasharray={j ? '6 2' : undefined}
                        />
                        <circle cx={x(a)} cy="0" r="3" fill={colour} />
                        <circle cx={x(b)} cy="0" r="3" fill={colour} />
                      </g>
                    )
                  })}
              </g>
            ))}
          </g>
        ))}
      </svg>
    </figure>
  )
}
function RangePractice(p: ToolProps) {
  const { s, id, r } = p,
    { guide, c, b, listen, song, voice, take, logs, add, go } = context(p)
  const latest = logs.find((q) => q.tag === 'try' && q.take && q.take === take?.id)
  const reviewed = latest && logs.some((q) => q.link === latest.id)
  const temp = pendingExercise(p)
  const draftKey = id + '/' + [song.uid, ...r].join(',')
  const saved = c.drafts.get(draftKey)?.split('/')
  const bandSaved =
    latest?.values?.length === 3
      ? latest.values.slice(1)
      : (saved?.slice(0, 2).map(Number) ?? b.comfort ?? [55, 72])
  const lo = clamp(Math.round(bandSaved[0]), 24, 95)
  const [band, set] = useState<Segment>([lo, clamp(Math.round(bandSaved[1]), lo + 1, 96)]),
    [root, note] = useState(temp?.root ?? (saved ? +saved[2] : (b.comfort?.[0] ?? 57)))
  const [vowel, pick] = useState(latest?.text ?? saved?.[4] ?? 'あ'),
    [bpm, speed] = useState(latest?.value ?? (saved ? +saved[3] : s.prefs.bpm)),
    [comfort, rate] = useState(3)
  const [selected, choose] = useState(0),
    [up, markUp] = useState<Segment>(band),
    [down, markDown] = useState<Segment>(band)
  const [status, change] = useState('yes')
  const q = latest?.range ?? r
  const cells = id === 'N057' ? revisitCells(band, vowel, b.entries ?? []) : []
  const suggestion =
    cells.find((x) => x.state === 'pending' && x.last?.take === take?.id) ??
    cells.find((x) => x.state === 'empty') ??
    cells.find((x) => x.state === 'thin') ??
    cells.find((x) => x.state === 'failed') ??
    cells.find((x) => x.state === 'pending')
  const target = cells.find((x) => x.n === selected) ?? suggestion
  const pending = target?.state === 'pending' ? target.last : undefined
  const [checked, check] = useState<{ id: string; result: ReturnType<typeof cellQuality> }>()
  const ref = c.records.find((t) => pending && t.id === pending.take)
  useEffect(() => {
    if (!pending || !ref || !target) return
    let active = true
    const range = pending.range
    void read(ref.id)
      .then((v) => {
        if (active && v?.student && s.coach.profile === ref.profile)
          check({
            id: pending.id,
            result: cellQuality(v.student.frames, range, target.n, ref.conditions?.a4 ?? s.prefs.a4),
          })
      })
      .catch(s.error)
    return () => {
      active = false
    }
  }, [pending?.id, ref?.id, c.profile, target?.n])
  const result = pending && checked?.id === pending.id ? checked.result : undefined
  const phrase = useMemo(
    () => (id === 'N056' && guide ? reflectPhrase(song, r, band, root, s.prefs.a4) : undefined),
    [id, song, guide, r[0], r[1], band, root, s.prefs.a4],
  )
  const exercise =
    id === 'N056'
      ? phrase?.tones
      : id === 'N058'
        ? doubleScale(band, bpm, vowel)
        : target && target.state !== 'skip'
          ? [{ note: target.n, start: 0.3, end: 1.6, text: vowel }]
          : undefined
  const plan = useMemo(
    () => (exercise?.length ? pianoPlan(exercise, '♫ ' + id, s.prefs.a4) : undefined),
    [id, JSON.stringify(exercise), s.prefs.a4],
  )
  const originated = temp?.id === id && temp
  const pair = b.entries?.find(
    (e) =>
      e.source === (originated ? originated.source : song.uid) &&
      e.tool === 'N055' &&
      e.tag === 'before' &&
      !e.done,
  )
  const restore = (next = id) => {
    if (!originated || !c.before) return
    p.player.stop()
    c.before()
    const range = s.song.uid === originated.source ? originated.range : c.range
    c.drafts.set(id + '/' + [s.song.uid, ...range].join(','), [...band, root, bpm, vowel].join('/'))
    c.browse(next, range)
  }
  const make = () => {
    if (!plan) return
    const n = exercise![0].note
    p.player.stop()
    const demo = plan.render()
    if (originated) c.before?.()
    const source = s.song.uid
    c.practice(demo, bpm, true)
    if (c.before)
      warmups.set(c.before, {
        uid: plan.uid,
        id,
        source,
        range: originated ? originated.range : [...r],
        band,
        root,
        bpm,
        vowel,
      })
    record(
      { ...p, r: [0, demo.duration] },
      { tag: 'try', values: [n, band[0], band[1]], value: bpm, text: vowel, link: source },
      { intent: id === 'N056' ? '따라 부르기' : '기준음과 프레이즈' },
    )
  }
  if (id === 'N056' && !guide) return needGuide()
  const same =
    !!latest &&
    latest.text === vowel &&
    latest.value === bpm &&
    latest.values?.[1] === band[0] &&
    latest.values?.[2] === band[1]
  const history = directionRows(logs, vowel, bpm)
  return (
    <>
      {originated && (
        <div className="next-match">
          <button data-run-return="" onClick={() => restore()}>
            {tr('원곡의 같은 곳으로', 'Return to original position', '元の位置へ戻る')}
          </button>
          {pair && (
            <button onClick={() => restore('N055')}>
              {tr('같은 소절 준비 후 녹음', 'Return for the after take', '同じ一節の準備後録音へ')}
            </button>
          )}
          {listen(voice, q)}
        </div>
      )}
      <Bounds
        band={band}
        set={(v) => {
          set(v)
          markUp(v)
          markDown(v)
          choose(0)
        }}
      />
      {id !== 'N056' ? (
        <div className="fields">
          <Choose
            name={tr('모음', 'Vowel', '母音')}
            value={vowel}
            set={(v) => {
              pick(v)
              choose(0)
            }}
            items={vowelList}
          />
          <Num title="BPM" value={bpm} min={35} max={220} set={speed} />
        </div>
      ) : (
        <>
          <Num
            title={tr('희망 시작음', 'Desired start', '希望の初音') + ' ' + noteName(root)}
            min={24}
            max={96}
            value={root}
            set={note}
          />
          {phrase ? (
            <>
              <p>{phrase.tones.map((x) => noteName(x.note) + ' ' + x.text).join(' · ')}</p>
              {phrase.shifted && (
                <small>
                  {tr(
                    '상하한에 맞춰 시작음을 조정했습니다.',
                    'Start adjusted to stay in range.',
                    '音域に合わせて初音を調整。',
                  )}
                </small>
              )}
              {!!phrase.unknown && (
                <small>{tr('모음 미확인 위치는 허밍 ん', 'Unknown vowels use ん', '母音未確認はん')}</small>
              )}
            </>
          ) : (
            tr(
              '음역 안에 들어오는 짧은 소절을 고르세요.',
              'Choose a shorter phrase within range.',
              '音域内に収まる短い一節を選択。',
            )
          )}
        </>
      )}
      {id === 'N057' && (
        <>
          <small>
            {tr(
              '얇은 칸부터 한 번씩 확인합니다. 문턱은 ±50 ct입니다.',
              'Revisit sparse cells once. Target ±50 ct.',
              '記録の少ない音から確認。目安±50 ct。',
            )}
          </small>
          <Choose
            name={tr('확인할 칸', 'Cell to check', '確認する音')}
            value={String(target?.n ?? '')}
            set={(v) => choose(+v)}
            items={[
              ...(!suggestion ? [['', tr('확인 완료', 'All checked', '確認済み')] as [string, string]] : []),
              ...cells.map((x): [string, string] => [
                String(x.n),
                noteName(x.n) +
                  ' · ' +
                  x.count +
                  ' · ' +
                  label(
                    (
                      {
                        empty: '미시도|Untried|未試行',
                        failed: '입력 불량|Check input|入力不良',
                        skip: '제외|Excluded|除外',
                        pending: '확인 중|Pending|確認中',
                        thin: '표본 적음|Sparse|少数',
                        ready: '확인함|Checked|確認済み',
                      } as Record<string, string>
                    )[x.state],
                  ),
              ]),
            ]}
          />
          {target && (
            <button
              onClick={() => {
                if (target.state === 'skip' && target.last) amend(s, target.last)
                else add({ tag: vowel, value: target.n, text: 'skip', take: undefined })
                choose(0)
              }}
            >
              {target.state === 'skip'
                ? tr('다시 포함', 'Include again', '戻す')
                : tr('이 칸 건너뛰기', 'Skip cell', 'この音を除外')}
            </button>
          )}
          {pending &&
            ref &&
            listen(ref, pending.range, tr('▶ 미확인 시도', '▶ Pending take', '▶ 未確認の録音'))}
          {result && pending && target && (
            <div className="next-match">
              <b>
                {pending.text} · {noteName(target.n)} ·{' '}
                {result.confident
                  ? (result.hit ? '✓ ' : '↺ ') + signed(result.cents, ' ct')
                  : tr('측정 보류', 'Unreliable', '測定保留')}
              </b>
              <Num
                title={tr('편안함 1–5', 'Comfort 1–5', '楽さ 1–5')}
                min={1}
                max={5}
                value={comfort}
                set={rate}
              />
              <button
                onClick={() => {
                  add({
                    tag: pending.text,
                    link: pending.id,
                    value: target.n,
                    source: pending.source,
                    take: pending.take,
                    range: pending.range,
                    tempo: pending.tempo,
                    key: pending.key,
                    values: [+result.confident, +!!result.hit, comfort, result.cents ?? 0],
                    text: result.confident ? 'measured' : 'failed',
                  })
                  choose(0)
                }}
              >
                {tr('측정과 체감 저장', 'Save evidence & comfort', '測定と体感を保存')}
              </button>
            </div>
          )}
          {reviewed && <small>✓ {tr('저장됨', 'Saved', '保存済み')}</small>}
          {logs.some((e) => e.tag === vowel && e.values?.length === 4) && (
            <details>
              <summary>
                {tr('도달 여부와 편안함 기록', 'Pitch and comfort history', '到達と楽さの記録')}
              </summary>
              {logs
                .filter(
                  (e) =>
                    e.tag === vowel &&
                    e.values?.length === 4 &&
                    e.value != null &&
                    e.value >= band[0] &&
                    e.value <= band[1],
                )
                .map((e) => (
                  <div key={e.id} className="tool-line">
                    <b>
                      {date(e.at)} · {noteName(e.value!)} {vowel}
                    </b>
                    <span>
                      {e.values![0]
                        ? (e.values![1]
                            ? tr('도달', 'Reached', '到達')
                            : tr('미도달', 'Outside target', '目標外')) +
                          ' · ' +
                          signed(e.values![3], ' ct')
                        : tr('입력 불량', 'Check input', '入力不良')}
                    </span>
                    <small>
                      {tr('편안함', 'Comfort', '楽さ')} {e.values![2]}/5
                    </small>
                    {listen(
                      c.records.find((t) => t.id === e.take),
                      e.range,
                    )}
                  </div>
                ))}
            </details>
          )}
          {go('D06')}
        </>
      )}
      {id === 'N058' && (
        <>
          <p>
            {tr(
              '같은 모음으로 올라갔다 내려온 뒤 전환을 느낀 구간을 각각 표시하세요.',
              'Mark felt changes separately on the ascent and descent.',
              '同じ母音で上行・下行し、変化を感じた範囲を別々に記録。',
            )}
          </p>
          <Choose
            name={tr('전환 느낌', 'Perceived change', '切替の体感')}
            items={[
              ['yes', tr('표시', 'Mark', '記録')],
              ['no', tr('판단 보류', 'Unsure', '保留')],
            ]}
            value={status}
            set={change}
          />
          {!same && (
            <small>
              {tr(
                '먼저 이 모음과 속도로 녹음하세요. 느낌은 직접 표시합니다.',
                'Record this vowel and speed before marking how it felt.',
                'まず同じ母音と速度で録音し、体感を自分で記録します。',
              )}
            </small>
          )}
          {history.map(({ tag, rows }, i) => (
            <div key={tag} className="tool-line">
              <b>
                {i ? '↘' : '↗'}　{vowel} · {bpm} BPM
              </b>
              {same && latest && (
                <>
                  <Bounds
                    mark={i ? '↘' : '↗'}
                    within={band}
                    band={i ? down : up}
                    set={i ? markDown : markUp}
                  />
                  <button
                    disabled={status === 'no'}
                    onClick={() => {
                      const old = rows.find((e) => e.link === latest.id)
                      const range = directionWindow(band, bpm, q, i === 1)
                      if (old) amend(s, old, { values: i ? down : up, range })
                      else
                        add({ tag, text: vowel, value: bpm, values: i ? down : up, link: latest.id, range })
                    }}
                  >
                    {rows.some((e) => e.link === latest.id) ? tr('수정', 'Edit', '更新') : '+'}{' '}
                    {i ? '↘' : '↗'}
                  </button>
                </>
              )}
              {rows.map((e) => (
                <small key={e.id}>
                  {date(e.at)} · {e.values?.map(noteName).join(' – ')}{' '}
                  {listen(
                    c.records.find((t) => t.id === e.take),
                    e.range,
                    '▶ ' + (i ? '↘ ' : '↗ ') + new Date(e.at).toLocaleTimeString(),
                  )}
                </small>
              ))}
            </div>
          ))}
          <DirectionPlot history={history} />
        </>
      )}
      <div className="tools">
        {plan && (
          <button
            onClick={() => {
              const name = tr('▶ 연습 음형', '▶ Pattern', '▶ 音型')
              if (p.player.playing === name) return p.player.stop()
              const samples = plan.render().guide!.samples
              p.player.play(name, [samples], [0, plan.duration])
            }}
          >
            {tr('▶ 연습 음형', '▶ Pattern', '▶ 音型')}
          </button>
        )}
        <button disabled={!plan} onClick={make}>
          ● {tr('이 음형 녹음', 'Record pattern', 'この音型を録音')}
        </button>
      </div>
    </>
  )
}

const localTime = (t: number) => localDate(t) + 'T' + new Date(t).toTimeString().slice(0, 5)
const stamp = (t: number) => localTime(t).replace('T', ' ')
const minutes = (t: number) => (t > 0 && t < 6000 ? '<0.1' : String(+(t / 60000).toFixed(1)))
function Week(p: ToolProps) {
  const { s } = p,
    { logs, c, add, go } = context(p)
  const form = useRef<HTMLDivElement>(null)
  const [editing, edit] = useState('')
  const target = logs.find((v) => v.id === editing)
  const [from, start] = useState(localTime(Date.now() - 20 * 60000)),
    [to, end] = useState(localTime(Date.now()))
  const [kind, choose] = useState('0'),
    [estimate, mark] = useState(true),
    [memo, write] = useState(''),
    [first, move] = useState(week(day()))
  const options = [
    '수업|Lesson|レッスン',
    '말하기|Speaking|会話',
    '공연|Performance|本番',
    '연습|Rehearsal|練習',
    '기타|Other|その他',
  ].map(label)
  const a = Date.parse(from),
    z = Date.parse(to),
    ok = Number.isFinite(a) && z > a && z <= Date.now()
  const rows = Array.from({ length: 7 }, (_, i) => {
    const d = daysAfter(first, i)
    return { d, ...activities(logs, c.records, [d, daysAfter(d, 1)]) }
  })
  const measure = activities(logs, c.records, [first, daysAfter(first, 7)])
  const existing = ok
    ? activities(
        logs.filter((e) => e !== target),
        c.records,
        [a, z],
      )
    : undefined
  const fields = {
    tag: options[+kind],
    text: memo,
    author: estimate ? 'estimate' : 'clock',
    values: [a, z],
    take: undefined,
    source: undefined,
    value: +kind,
  }
  const duplicate = logs.some(
    (e) =>
      e !== target &&
      e.values?.[0] === a &&
      e.values[1] === z &&
      e.text === memo &&
      (e.value === +kind || e.tag === options[+kind]),
  )
  return (
    <>
      <div ref={form} className="fields">
        <Choose
          name={tr('활동', 'Activity', '活動')}
          value={kind}
          set={choose}
          items={options.map((v, i) => [String(i), v])}
        />
        <Check title={tr('추정 시간', 'Estimated', '推定時間')} value={estimate} set={mark} />
        <label>
          {tr('시작', 'Start', '開始')}
          <input type="datetime-local" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          {tr('끝', 'End', '終了')}
          <input type="datetime-local" value={to} onChange={(e) => end(e.target.value)} />
        </label>
        <Field title={tr('메모', 'Memo', 'メモ')} value={memo} set={write} />
      </div>
      {!ok ? (
        <p>
          {tr(
            '지난 활동의 시작과 끝을 확인하세요.',
            'Check both times for a past activity.',
            '過去の開始・終了時刻を確認。',
          )}
        </p>
      ) : (
        <p>
          {minutes(z - a)} min · {tr('녹음과 겹침', 'Overlap with recordings', '録音と重複')}{' '}
          {minutes(existing?.recorded ?? 0)} min
          {!!existing?.input && (
            <small>
              {' '}
              · {tr('다른 활동과 겹침', 'Overlap with other activities', '他の活動と重複')}{' '}
              {minutes(existing.input)} min
            </small>
          )}
        </p>
      )}
      {duplicate && (
        <small>
          {tr('이미 기록한 활동입니다.', 'This activity is already logged.', 'すでに記録されています。')}
        </small>
      )}
      <button
        disabled={!ok || duplicate}
        onClick={() => {
          if (target ? amend(s, target, fields) : add(fields)) {
            move(week(a))
            write('')
            edit('')
          }
        }}
      >
        {target
          ? tr('활동 수정 저장', 'Save activity', '活動の変更を保存')
          : '+ ' + tr('활동 기록', 'Log activity', '活動を記録')}
      </button>
      {target && (
        <Command
          symbol="cancel"
          label={tr('수정 취소', 'Cancel edit', '編集をやめる')}
          onClick={() => {
            edit('')
            write('')
          }}
        />
      )}
      <div className="tools">
        <button onClick={() => move(daysAfter(first, -7))}>← 7</button>
        <b>
          {localDate(first)} – {localDate(rows[6].d)}
        </b>
        <button disabled={first >= week(day())} onClick={() => move(daysAfter(first, 7))}>
          7 →
        </button>
      </div>
      <small>
        {tr(
          '겹친 시간은 한 번만 더합니다. 녹음은 저장 시각에서 녹음 길이를 뺀 근삿값입니다. 빈 날은 기록이 없습니다.',
          'Overlaps count once. Recording times use save time and clip duration. Blank days have no data.',
          '重複は一度だけ集計。録音は保存時刻と長さから推定。空欄は記録なし。',
        )}
      </small>
      <table>
        <thead>
          <tr>
            <th>min</th>
            <th>{tr('활동', 'Activity', '活動')}</th>
            <th>{tr('녹음', 'Audio', '録音')}</th>
            <th>{tr('겹침', 'Both', '重複')}</th>
            <th>{tr('합계', 'Total', '合計')}</th>
          </tr>
        </thead>
        <tbody>
          {[...rows, { d: 0, ...measure }].map((x) => (
            <tr key={x.d}>
              <th>{x.d ? localDate(x.d).slice(5) : 'Σ'}</th>
              {[x.input, x.recorded, x.overlap, x.total].map((v, i) => (
                <td key={i}>{v ? minutes(v) : ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {logs
        .filter((e) => e.values?.length === 2 && e.values[1] > first && e.values[0] < daysAfter(first, 7))
        .map((e) => (
          <div className="tool-line" key={e.id}>
            <b>
              {options[e.value ?? -1] ?? e.tag} · {e.author === 'estimate' ? '≈ ' : ''}
              {minutes(e.values![1] - e.values![0])} min
            </b>
            <small>
              {stamp(e.values![0])} – {stamp(e.values![1])}
            </small>
            <span>{e.text}</span>
            <button
              onClick={() => {
                edit(e.id)
                choose(String(e.value ?? Math.max(0, options.indexOf(e.tag))))
                write(e.text)
                mark(e.author === 'estimate')
                start(localTime(e.values![0]))
                end(localTime(e.values![1]))
                form.current?.querySelector('select')?.focus()
                form.current?.scrollIntoView({ block: 'center' })
              }}
            >
              {tr('활동 수정', 'Edit activity', '活動を編集')}
            </button>
            <Command
              disabled={e === target}
              onClick={() => amend(s, e)}
              symbol="delete"
              label={tr('삭제', 'Delete', '削除')}
            />
          </div>
        ))}
      {go('J05')}
    </>
  )
}
function BreathPlan({ p, index }: { p: ToolProps; index: number }) {
  const { song, go } = context(p)
  const cues = song.lyrics!.cues
  const item = cues[index]
  const [a, first] = useState(item.breath ?? '')
  const [b, second] = useState(item.alternate ?? '')
  const [busy, wait] = useState(false)
  const changed = a !== (item.breath ?? '') || b !== (item.alternate ?? '')
  if (item.locked)
    return (
      <div className="tools">
        {tr(
          '잠긴 줄입니다. 먼저 잠금을 해제하세요.',
          'Unlock this line first.',
          '先にこの行のロックを解除。',
        )}
        {go('F01')}
      </div>
    )
  return (
    <>
      <div className="fields">
        <Field title={tr('숨과 연결 A', 'Breath and link A', 'ブレスとつなぎ A')} value={a} set={first} />
        <Field title={tr('숨과 연결 B', 'Breath and link B', 'ブレスとつなぎ B')} value={b} set={second} />
      </div>
      <div className="tools">
        <Command
          symbol="save"
          label={tr('숨표 저장', 'Save breath marks', 'ブレスを保存')}
          disabled={busy || !changed}
          onClick={() => {
            const updated = cues.map((x, i) =>
              i === index ? { ...item, breath: a.trim() || undefined, alternate: b.trim() || undefined } : x,
            )
            wait(true)
            void changeCues(p, updated)
              .catch(p.s.error)
              .finally(() => wait(false))
          }}
        />
        <Undo p={p} />
      </div>
    </>
  )
}
function Breath(p: ToolProps) {
  const { r } = p,
    { song, c, here, add, listen, go } = context(p)
  const [short, limit] = useState(false)
  const cues = song.lyrics?.cues ?? []
  const places = regionCues(cues, r, song.duration).filter((x) => x.i > 0 && x.cue.t > r[0])
  const [selected, select] = useState('')
  const where = places.find((x) => String(x.i) === selected) ?? places[0]
  const marked = places.some((x) => x.cue.breath || x.cue.alternate)
  const rows = c
    .overlapping(r)
    .filter((e) => !e.conditions?.mixed && !['무성', '레이어'].includes(e.conditions?.intent ?? ''))
  const a = useRecording(p, rows.find((e) => e.conditions?.plan === 'A')?.id ?? rows[0]?.id ?? '', rows, 'A')
  const b = useRecording(
    p,
    rows.find((e) => e.conditions?.plan === 'B' && e.id !== a.id)?.id ??
      rows.find((e) => e.id !== a.id)?.id ??
      '',
    rows.filter((e) => e.id !== a.id),
    'B',
  )
  const units = [a, b].map(({ other, cues: original }) =>
    other ? breathEdges(song, other, cut(r, 1), original).filter((e) => e.at > r[0] && e.at < r[1]) : [],
  )
  const reviews = units[0]
    .map((edge, i) => {
      const data = units.map((list) => list[i])
      const first = data[0]?.previous,
        second = data[1]?.previous
      const delta = first != null && second != null ? second - first : undefined
      return { edge, data, delta }
    })
    .filter(({ data, delta }) => !short || data.some((e) => e?.short) || Math.abs(delta ?? 0) >= 0.09)
  const ms = (s?: number) => (s == null ? '—' : Math.round(s * 1000) + ' ms')
  return (
    <>
      <p>
        {tr(
          '숨표 앞 모음부터 다음 모음까지 듣고 들숨 여부를 직접 표시하세요. 무음은 −60 dBFS 아래의 측정 구간입니다.',
          'Review vowel endings through the next entry. Mark breaths by ear. Quiet frames are below −60 dBFS.',
          '前の母音から次の入りまで聴き、吸気を手動で記録。静音は−60 dBFS未満。',
        )}
      </p>
      {where ? (
        <>
          <Choose
            name={tr('숨표 위치', 'Breath position', 'ブレスの位置')}
            value={String(where.i)}
            set={select}
            items={places.map(({ i, cue }) => [
              String(i),
              seconds(cue.t, true) +
                ' · ' +
                (cues[i - 1].original || cues[i - 1].text) +
                ' ｜ ' +
                (cue.original || cue.text),
            ])}
          />
          <BreathPlan
            key={JSON.stringify([where.i, where.cue.breath, where.cue.alternate])}
            index={where.i}
            p={p}
          />
          {marked && (
            <button
              onClick={() =>
                record(p, { tag: 'AB' }, { rounds: 2, alternate: true, rest: 2, intent: '따라 부르기' }, r)
              }
            >
              ● {tr('숨 계획 A와 B 연속 녹음', 'Record A and B in turn', 'AとBを連続録音')}
            </button>
          )}
        </>
      ) : (
        <div className="tools">
          {tr(
            '이어지는 두 가사 줄을 포함하세요.',
            'Select two consecutive lyric lines.',
            '連続する歌詞を2行選択してください。',
          )}
          {go('JP')}
        </div>
      )}
      <div className="fields">
        {a.menu}
        {b.menu}
      </div>
      <div className="tools">
        {go('J03')}
        {go('F04')}
        {go('G04')}
      </div>
      {!rows.length && needVoice()}
      {!marked && where && (
        <p>
          {tr(
            '가사에 숨표 A 또는 B를 먼저 넣으세요.',
            'Mark breath A or B in the lyrics.',
            '歌詞にブレス A または B を指定。',
          )}
        </p>
      )}
      <Check
        title={tr('앞말이 짧은 후보만', 'Short endings only', '短い語尾候補のみ')}
        value={short}
        set={limit}
      />
      {short && !reviews.length && (
        <small>
          {tr(
            '확인 가능한 짧은 앞말이 없습니다.',
            'No confirmed short endings.',
            '確認できる短い語尾はありません。',
          )}
        </small>
      )}
      {reviews.map(({ edge: { cue, prev, at }, data, delta }) => {
        return (
          <div className="tool-line" key={at}>
            <b>
              {prev.original || prev.text} ｜ {cue.original || cue.text}
            </b>
            <small>
              {tr('숨표', 'Breath', 'ブレス')} {cue.breath ? 'A' : ''} {cue.alternate ? 'B' : ''} ·{' '}
              {seconds(at, true)} {delta != null && ' · Δ ' + signed(delta * 1000, ' ms')}
            </small>
            {data.map((e, j) => {
              if (!e) return null
              const src = j ? b : a,
                key = j ? 'B' : 'A'
              const q: Segment = [
                Math.max(0, e.gap?.[0] != null ? e.gap[0] - (e.previous ?? 0.4) - 0.15 : at - 1.2),
                Math.min(song.duration, (e.next ?? at) + 0.6),
              ]
              const saved = here.find((v) => v.value === at && v.take === src.id)
              if (
                !src.take?.conditions ||
                src.take.conditions.range[1] <= at ||
                src.take.conditions.range[0] >= at
              )
                return null
              return (
                <div key={key}>
                  <small>
                    {key} · {tr('계획', 'Plan', '計画')} {src.take?.conditions?.plan ?? '—'} ·{' '}
                    {tr('앞말', 'Tail', '語尾')} {ms(e.previous)}
                    {e.short ? ' ↘' : ''} · {tr('무음', 'Quiet', '静音')} {ms(e.silence)} ·{' '}
                    {tr('다음 진입', 'Next entry', '入り')}{' '}
                    {signed(
                      e.next == null || !src.take?.conditions?.checked ? undefined : (e.next - at) * 1000,
                      ' ms',
                    )}
                  </small>
                  <div className="tools">
                    {listen(src.other, q, '▶ ' + key + ' ' + span(q))}
                    {e.gap &&
                      listen(src.other, [q[0], e.gap[0] + 0.04], '▶ ' + key + ' ↘ ' + seconds(at, true))}
                    <Choose
                      name={tr('들숨', 'Breath', '吸気') + ' ' + key + ' · ' + seconds(at, true)}
                      items={[
                        ['', '—'],
                        ['yes', tr('들림', 'Audible', '聞こえる')],
                        ['no', tr('안 들림', 'Not audible', '聞こえない')],
                        ['?', tr('보류', 'Unsure', '保留')],
                      ]}
                      value={saved?.tag ?? ''}
                      set={(tag) => {
                        if (saved) amend(p.s, saved, tag ? { tag } : undefined)
                        else if (tag) add({ tag, take: src.id, range: q, text: prev.text, value: at })
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}
    </>
  )
}
export default function Warmup(p: ToolProps) {
  switch (p.id) {
    case 'N053':
    case 'N054':
      return <Tools {...p} />
    case 'N055':
      return <Pair {...p} />
    case 'N059':
      return <Week {...p} />
    case 'N060':
      return <Breath {...p} />
    default:
      return <RangePractice {...p} />
  }
}
