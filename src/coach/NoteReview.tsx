import { ui, format, term, locale } from '../i18n/index.ts'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronLeft, ChevronRight, Play, Square, Mic } from 'lucide-react'
import { clamp, seconds, midi, noteName, type Segment, type Frame, type Track } from '../audio/core.ts'
import type { Audition } from './useAudition.ts'
import { type Summary } from '../history.ts'
import { modulation, voiced, type Edit } from './analysis.ts'
import type { evaluate } from './performance.ts'
import { moments, pitchTrace, listenRange, framesIn, type Moment } from './listening.ts'
import type { Props } from './fields.tsx'
import './noteReview.css'

type ReviewProps = Props & {
  range: Segment
  result: ReturnType<typeof evaluate>
  voice: Frame[]
  target: Frame[]
  reference: Track
  prior?: Frame[]
  pitch: boolean
  guide: boolean
  original: boolean
  first?: Summary
  previous?: Summary
  audition: Audition
  retry: (range: Segment) => void
  select: (range: Segment) => void
}
const sign = (v: number) => (v > 0 ? '+' + v : String(v))
const label = (n: Moment) => (n.extra ? ui('내 소리') : format('{}음', n.number ?? '—'))
const id = (n: Moment) => n.start + '/' + n.extra
const options = ['전체', '차이', '미대응', '확인', '보류']
const noEdits: Edit[] = []
const noCues: never[] = []

function Playhead({ s, range: [a, b] }: Props & { range: Segment }) {
  const time = useSyncExternalStore(s.subscribe, () => s.time)
  if (time < a || time > b) return null
  return (
    <path
      className="note-playhead"
      d={'M' + (420 * (time - a)) / (b - a) + ' 0v126'}
      stroke="#15192a"
      strokeWidth="2"
    />
  )
}

function Trace({
  voice,
  target,
  prior,
  items,
  focus,
  choose,
  range,
  clock,
  name,
}: {
  voice: Frame[]
  target: Frame[]
  prior?: Frame[]
  items: Moment[]
  focus: Moment
  choose: (n: Moment) => void
  range: Segment
  clock?: Props['s']
  name: (n?: number) => string
}) {
  const span = listenRange(focus, range, 1.25)
  const [a, b] = span
  const geometry = useMemo(() => {
    const tracks = [target, prior ?? [], voice].map((data) => framesIn(data, [a, b]))
    let min = Infinity,
      max = -Infinity
    for (const frames of tracks)
      for (const f of frames)
        if (voiced(f)) {
          const p = midi(f.hz)
          min = Math.min(min, p)
          max = Math.max(max, p)
        }
    if (!Number.isFinite(min)) {
      min = 60
      max = 63
    }
    const center = (min + max) / 2
    const height = Math.max(4, max - min + 1.2)
    const x = (time: number) => (420 * (time - a)) / (b - a)
    const y = (note: number) => 56 - (94 * (note - center)) / height
    return { lines: tracks.map((frames) => pitchTrace(frames, x, y)), x, y, center, height }
  }, [a, b, voice, target, prior])
  const { x, y, center, height, lines } = geometry
  const visible = items.filter((n) => n.start < b && n.end > a)
  const index = items.indexOf(focus)
  const pick = (clientX: number, element: HTMLDivElement) => {
    const box = element.getBoundingClientRect()
    const t = a + (b - a) * clamp((clientX - box.left) / box.width, 0, 1)
    const distance = (n: Moment) => Math.max(n.start - t, 0, t - n.end)
    choose(visible.reduce((best, n) => (distance(n) < distance(best) ? n : best), focus))
  }
  const x0 = x(focus.start),
    width = Math.min(420 - x0, x(focus.end) - x0)
  const grid = Array.from({ length: Math.floor(height) + 1 }, (_, i) => Math.ceil(center - height / 2) + i)
  const lyrics: Moment[] = []
  for (const n of visible) {
    if (!n.syllable || n.extra || n === focus || Math.abs(x(n.start) - x0) < 42) continue
    if (!lyrics.length || x(n.start) - x(lyrics.at(-1)!.start) > 42) lyrics.push(n)
  }
  if (focus.syllable) lyrics.push(focus)
  return (
    <div
      className="note-trace"
      role="slider"
      tabIndex={0}
      aria-label={ui('시간순 음표 탐색')}
      aria-valuemin={1}
      aria-valuemax={items.length}
      aria-valuenow={index + 1}
      aria-valuetext={
        label(focus) +
        ' ' +
        focus.syllable +
        ' ' +
        seconds(focus.start, true) +
        ' ' +
        name(focus.target ?? focus.heard) +
        ' ' +
        term(focus.status)
      }
      onKeyDown={(e) => {
        const dest: Record<string, number> = {
          ArrowLeft: index - 1,
          ArrowRight: index + 1,
          ArrowUp: index + 1,
          ArrowDown: index - 1,
          Home: 0,
          End: items.length - 1,
        }
        if (e.key in dest) {
          e.preventDefault()
          e.stopPropagation()
          choose(items[clamp(dest[e.key], 0, items.length - 1)])
        }
      }}
      onClick={(e) => pick(e.clientX, e.currentTarget)}
    >
      <svg aria-hidden viewBox="0 0 420 126" preserveAspectRatio="none">
        <rect x={x0} y={0} width={width} height={125} fill="#e1e6ff" />
        {grid.map((n) => (
          <path key={n} d={'M0 ' + y(n) + 'h420'} stroke="#707c9e" opacity={0.16} />
        ))}
        {visible.map((n) => (
          <g key={id(n)}>
            <path d={'M' + x(n.start) + ' 0v109'} stroke="#6d7189" opacity={n === focus ? 0.8 : 0.16} />
            <path
              d={'M' + x(n.start) + ' 118H' + x(n.end)}
              stroke={
                n === focus
                  ? '#15192a'
                  : n.status === '미대응'
                    ? '#9d4213'
                    : n.status === '차이'
                      ? '#a94b00'
                      : '#67739c'
              }
              strokeWidth={n === focus ? 5 : 2}
              strokeDasharray={n.status === '미대응' ? '4 3' : undefined}
            />
          </g>
        ))}
        {lines.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={['#525b7c', '#b65108', '#263fea'][i]}
            strokeWidth={[4, 1.5, 2][i]}
            strokeDasharray={i === 1 ? '4 4' : undefined}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        ))}
        {clock && <Playhead s={clock} range={span} />}
      </svg>
      {lyrics.map((n) => (
        <span
          key={id(n)}
          aria-hidden
          style={{ left: clamp(x(n.start) / 4.2, 0, 90) + '%' }}
          data-focus={n === focus}
        >
          {Array.from(n.syllable).slice(0, 3).join('')}
        </span>
      ))}
    </div>
  )
}

export function NoteReview({
  s,
  result,
  voice,
  target,
  range,
  reference,
  prior,
  pitch,
  guide,
  previous,
  first,
  audition,
  retry,
  select,
  original,
}: ReviewProps) {
  const r = s.current,
    edits = guide && !original ? (r?.edits ?? noEdits) : noEdits
  const cues = s.song.lyrics?.cues ?? noCues
  const free = result.freeTime
  const items = useMemo(() => moments(result, cues, edits, pitch, free), [result, cues, edits, pitch, free])
  const [filter, restrict] = useState('전체')
  const [key, set] = useState('')
  const [padding, pad] = useState(0.32)
  const { playing, cancel, play } = audition
  const lists = useMemo(
    () => options.map((k) => items.filter((n) => k === '전체' || n.status === k || n.mark === k)),
    [items],
  )
  const active = lists[options.indexOf(filter)].length ? filter : '전체'
  const list = lists[options.indexOf(active)]
  const offset = 12 * Math.log2(440 / (s.conditions?.a4 ?? s.prefs.a4))
  const name = (p?: number) => (p == null ? '—' : noteName(p + offset))
  const noteOptions = useMemo(
    () =>
      list.map((n) => (
        <option key={id(n)} value={id(n)}>
          {n.extra ? seconds(n.start, true) : label(n)} {n.syllable || name(n.target ?? n.heard)} ·{' '}
          {term(n.mark) || term(n.status)}
        </option>
      )),
    [list, offset, locale],
  )
  const focus =
    list.find((n) => id(n) === key) ??
    list.reduce<Moment | undefined>((best, n) => (!best || n.weight > best.weight ? n : best), undefined)
  const row = focus?.row
  const vibration = useMemo(() => row && modulation(framesIn(voice, [row.heard, row.until])), [row, voice])
  if (!focus) return null
  const choose = (n: Moment, k = active) => {
    cancel()
    restrict(k)
    set(id(n))
  }
  const move = (step: number) => choose(list[(list.indexOf(focus) + step + list.length) % list.length])
  const cut = listenRange(focus, range, padding)
  const audible = playing?.endsWith(' 음 듣기')
  const controls: [string, Track | Summary][] = [
    [guide ? '목표' : '기준', reference],
    [s.demo ? '예시' : '이번', s.song.student!],
  ]
  if (previous) controls.splice(1, 0, ['이전', previous])
  if (first && first !== previous) controls.splice(1, 0, ['첫 시도', first])
  const measured = result.stable && !row?.over && row
  const ct = measured && pitch ? row.cents : undefined
  const status = !row
    ? focus.extra
      ? '목표와 대응 없음'
      : '내 소리와 대응 없음'
    : row.over
      ? '입력 과다'
      : (result.stats.reason ??
        (ct == null
          ? '듣고 확인'
          : ct === 0
            ? '중심 일치'
            : Math.abs(ct) + ' ct ' + ui(ct < 0 ? '낮음' : '높음')))
  const detail =
    measured && !free
      ? [
          row.onset != null ? ui('진입') + ' ' + sign(row.onset) + ' ms' : ui('지연 미확인'),
          row.release != null ? ui('끝') + ' ' + sign(row.release) + ' ms' : '',
          ui('길이') + ' ' + sign(row.duration) + ' ms',
        ]
          .filter(Boolean)
          .join('  ·  ')
      : free
        ? '자유 박자 · 시간 차이 보류'
        : '이 음을 앞뒤와 함께 들어 보세요.'
  return (
    <div className="note-review" role="group" aria-label={ui('음표 복습')}>
      <div className="note-paper">
        <div className="note-head">
          <span>
            {seconds(focus.start, true)}　{label(focus)}
          </span>
          <span>
            <i />
            {guide ? ui('목표') : ui('기준')}　
            {prior && (
              <>
                {ui('┄ 이전')}
                {'　'}
              </>
            )}
            <i />
            {s.demo ? ui('예시') : ui('이번')}
          </span>
        </div>
        <div className="note-caption" aria-live="polite" aria-atomic>
          <strong>{focus.syllable || name(focus.target ?? focus.heard)}</strong>
          <span>
            {focus.syllable
              ? name(focus.target) + ' → ' + name(focus.heard)
              : focus.target != null && focus.heard != null
                ? '→ ' + name(focus.heard)
                : ''}
          </span>
          <b data-attention={focus.status !== '대응'}>{term(status)}</b>
        </div>
        <Trace
          voice={voice}
          target={target}
          prior={prior}
          items={items}
          focus={focus}
          choose={(n) => choose(n, '전체')}
          range={range}
          clock={audible ? s : undefined}
          name={name}
        />
        <div className="note-timing">{term(detail)}</div>
        {measured && row.drift != null && Math.abs(row.drift) >= 10 && (
          <div className="note-timing">
            {ui('앞 20% → 끝 20%　중심 이동')} {sign(row.drift)} ct
          </div>
        )}
        {vibration && !row?.over && (
          <div className="note-timing">
            {ui('진동 추정')} {vibration.rate.toFixed(2)} {ui('Hz · 폭')} {Math.round(vibration.width)}{' '}
            {ui('ct · 기울기')} {sign(Math.round(vibration.slope))} ct/s
          </div>
        )}
      </div>
      <div className="note-nav">
        <select
          aria-label={ui('복습할 음')}
          value={active}
          onChange={(e) => {
            const k = e.target.value
            const next = lists[options.indexOf(k)]
            choose(next.includes(focus) ? focus : next[0], k)
          }}
        >
          {options.map((name, i) => (
            <option key={name} disabled={!lists[i].length} value={name}>
              {term(name)} {lists[i].length}
            </option>
          ))}
        </select>
        <button aria-label={ui('앞 음')} disabled={list.length < 2} onClick={() => move(-1)}>
          <ChevronLeft size={19} />
        </button>
        <select
          aria-label={ui('선택한 음표')}
          value={id(focus)}
          onChange={(e) => choose(list[e.target.selectedIndex])}
        >
          {noteOptions}
        </select>
        <button aria-label={ui('다음 음')} disabled={list.length < 2} onClick={() => move(1)}>
          <ChevronRight size={19} />
        </button>
      </div>
      <div className="note-audio">
        {controls.map(([title, track]) => (
          <button
            key={title}
            aria-label={term(title) + ' ' + ui('음 듣기')}
            aria-pressed={playing === title + ' 음 듣기'}
            onClick={() => play(title + ' 음 듣기', track, cut)}
          >
            {playing === title + ' 음 듣기' ? (
              <Square size={13} fill="currentColor" />
            ) : (
              <Play size={13} fill="currentColor" />
            )}
            {term(title)}
          </button>
        ))}
        <button
          className="primary"
          aria-label={ui('이 음 다시 부르기')}
          title={ui('이 음 다시 부르기')}
          onClick={() => {
            cancel()
            retry(cut)
          }}
        >
          <Mic />
        </button>
      </div>
      <div className="note-settings">
        <select
          aria-label={ui('앞뒤 여유')}
          value={padding}
          onChange={(e) => {
            cancel()
            pad(+e.target.value)
          }}
        >
          <option value={0}>{ui('한 음만')}</option>
          <option value={0.32}>{ui('앞뒤 0.32초')}</option>
          <option value={1}>{ui('앞뒤 1초')}</option>
        </select>
        {r && guide && !original && !focus.extra && (
          <select
            aria-label={ui('강사 판정')}
            value={focus.mark ?? ''}
            onChange={(e) => {
              const next = edits.filter(
                (x) =>
                  !(x.action === '확인' || x.action === '보류') ||
                  Math.abs(x.range[0] - focus.start) >= 0.0005,
              )
              if (e.target.value)
                next.push({
                  action: e.target.value as '확인' | '보류',
                  range: [focus.start, Math.min(s.duration, focus.end)],
                  value: 0,
                })
              void s.revise(next)
            }}
          >
            <option value="">{ui('검토 전')}</option>
            <option value="확인">{ui('확인')}</option>
            <option value="보류">{ui('보류')}</option>
          </select>
        )}
        <button
          onClick={() => {
            cancel()
            select(cut)
          }}
        >
          {ui('검토 범위로')}
        </button>
      </div>
      {r && <EarNote s={s} moment={focus} />}
      <details>
        <summary>{ui('음표를 읽는 법')}</summary>
        <p>
          {ui(
            '선을 짚거나 화살표 키로 옮겨 보세요. 기준과 내 소리를 같은 높이와 시간에 그렸습니다. 끊긴 선은 추정할 수 없는 부분입니다. 미대응은 두 음을 연결하지 못한 곳입니다. 소리를 직접 확인하세요.',
          )}
        </p>
        <p>
          {ui(
            '중심 50 ct, 진입 110 ms, 끝이나 길이 140 ms를 넘는 차이를 표시합니다. 양수는 높거나 늦거나 더 긴 경우입니다. 기준과 연주 조건에 따라 비교를 보류합니다. 진동은 해당 음에서 처음 확인된 약 0.7초 구간의 추정값입니다.',
          )}
        </p>
      </details>
    </div>
  )
}

function EarNote({ s, moment }: Props & { moment: Moment }) {
  const [drafts, edit] = useState<Record<number, string>>({})
  const [pending, save] = useState(false)
  const t = moment.start
  const draft = drafts[t] ?? ''
  const notes = s.notes.filter((n) => Math.abs(n.t - t) < 0.0005)
  const update = (text: string) => edit((current) => ({ ...current, [t]: text }))
  const store = async () => {
    if (!draft.trim() || pending) return
    save(true)
    try {
      if (await s.note([...s.notes, { t, text: draft.trim() }].sort((a, b) => a.t - b.t))) {
        update('')
        s.notify('이 음의 레슨 노트를 저장했습니다.')
      }
    } finally {
      save(false)
    }
  }
  return (
    <details className="ear-note">
      <summary>
        {ui('이 음의 레슨 노트')}
        {notes.length ? ' · ' + notes.length : ''}
        {draft ? ' ' + ui('· 작성 중') : ''}
      </summary>
      {notes.map((n, i) => (
        <p key={i}>{n.text}</p>
      ))}
      <label>
        {seconds(t, true)}　{format('{}에서 들은 차이', moment.syllable || label(moment))}
        <textarea
          rows={2}
          maxLength={2000}
          disabled={pending}
          value={draft}
          onChange={(e) => update(e.target.value)}
        />
      </label>
      <button disabled={!draft.trim() || pending} onClick={() => void store()}>
        {ui('이 음에 메모 저장')}
      </button>
    </details>
  )
}
