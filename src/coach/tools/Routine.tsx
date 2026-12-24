import { useEffect, useState } from 'react'
import { exercise, drills } from '../../audio/exercises.ts'
import { noteName, seconds } from '../../audio/core.ts'
import { read } from '../../history.ts'
import { term } from '../../i18n/index.ts'
import { Check, Num, Field } from '../fields.tsx'
import { single } from '../session.ts'
import { context, cut, date, span, History, signed, Choose, needVoice, type ToolProps } from './shared.tsx'
import { day } from './log.ts'
import { tr, label } from './catalog.ts'
import { record } from './Next.tsx'
import { week, usage, relativeLevel, pauses } from './routine.ts'
function Weekly(p: ToolProps) {
  const { s } = p,
    { b, c, logs, add } = context(p)
  const [manual, input] = useState(5),
    [rows, show] = useState<
      {
        start: number
        length: number
        voice: number
        high: number
        long: number
        missing: number
        low: number
        top: number
      }[]
    >([])
  const upper = b.comfort?.[1] ?? 72
  useEffect(() => {
    let active = true
    const scan = async () => {
      const res: typeof rows = []
      for (const t of c.records) {
        if (!active) return
        const start = week(t.created)
        let row = res.find((x) => x.start === start)
        if (!row) {
          row = { start, length: 0, voice: 0, high: 0, long: 0, missing: 0, low: Infinity, top: -Infinity }
          res.push(row)
        }
        row.length += t.seconds
        if (
          !t.conditions ||
          t.conditions.intent === '무성' ||
          t.conditions.intent === '레이어' ||
          t.conditions.mixed ||
          t.role === '낭독' ||
          t.role === '강사 시범' ||
          t.kind === '자유 연습'
        ) {
          row.missing++
          continue
        }
        const data = await read(t.id)
        if (!data?.student) {
          row.missing++
          continue
        }
        const u = usage(data.student, t.conditions.a4, upper - 2)
        if (!u.seconds) {
          row.missing++
          continue
        }
        row.voice += u.seconds
        row.high += u.top
        row.long = Math.max(row.long, u.longest)
        row.low = Math.min(row.low, u.lo)
        row.top = Math.max(row.top, u.hi)
      }
      if (active) show(res)
    }
    void scan().catch(s.error)
    return () => {
      active = false
    }
  }, [s.records, upper])
  return (
    <>
      <Num
        title={tr('별도 연습 (분)', 'Other practice (min)', '別の練習 (分)')}
        value={manual}
        min={1}
        max={720}
        set={input}
      />
      <button onClick={() => add({ tag: 'min', value: manual, take: undefined })}>+ {manual} min</button>
      <p>
        {tr(
          '전체 · 피치 검출 · 높은 음 · 최장 연속 · 미측정/낭독/혼합 수',
          'Total · voiced · high · longest · unknown/speech/mixed count',
          '全体・検出・高音・最長・不明/朗読/混声数',
        )}
      </p>
      {rows.map((v) => (
        <div className="tool-line" key={v.start}>
          <b>
            {date(v.start)} · {noteName(v.low)} – {noteName(v.top)}
          </b>
          {[v.length, v.voice, v.high, v.long].map((n) => seconds(n, true)).join(' · ')} · {v.missing} · +
          {logs.filter((x) => week(x.at) === v.start).reduce((n, e) => n + (e.value ?? 0), 0)} min
        </div>
      ))}
      <History p={p} />
    </>
  )
}
export function Routine(p: ToolProps) {
  const { s, r, id } = p,
    { b, c, logs, here, take, voice, listen, add, go, song } = context(p)
  const limits = b.limits?.day === day() ? b.limits : undefined
  const [top, set] = useState(limits?.top ?? b.comfort?.[1] ?? 72),
    [max, change] = useState(limits?.repeats ?? 10),
    [duration, length] = useState(10),
    [remaining, tick] = useState(0),
    [kind, choose] = useState('0'),
    [text, write] = useState(''),
    [effort, mark] = useState(2),
    [comfort, rate] = useState(3),
    [first, note] = useState(false),
    [restart, allow] = useState(true),
    [mute, quiet] = useState(false)
  const [wait, start] = useState<number>()
  const [drill, index] = useState(0)
  const root = b.comfort?.[0] ?? 55,
    upper = limits?.top ?? b.comfort?.[1] ?? 72
  const prior = here.find((e) => day(e.at) === day() && e.tag === 'I')
  const retryAllowed = prior ? prior.values?.[2] !== 0 : restart
  useEffect(() => {
    if (wait == null) return
    const step = () => {
      const left = Math.max(0, Math.ceil((wait - Date.now()) / 1000))
      tick(left)
      if (!left) {
        clearInterval(timer)
        start(undefined)
        if (id === 'J08') {
          const tag = prior ? 'II' : 'I'
          record(
            p,
            { tag, values: [duration, +first, +restart] },
            {
              role: '실전',
              stage: '화면 숨김',
              taskRange: true,
              firstNote: first,
              echo: first,
              silentGuide: true,
            },
            r,
          )
        } else add({ text, tag: tr('무성', 'Unvoiced', '無声'), value: duration })
      }
    }
    const timer = setInterval(step, 200)
    return () => clearInterval(timer)
  }, [wait])
  const timer = (
    <div className="tools">
      <Num title={tr('대기 (초)', 'Wait (s)', '待機 (秒)')} value={duration} min={1} max={600} set={length} />
      <button
        disabled={id === 'J08' && !retryAllowed && !!prior && !wait}
        onClick={() => {
          if (wait) start(undefined)
          else {
            tick(duration)
            start(Date.now() + duration * 1000)
          }
        }}
      >
        {wait ? '■ ' + remaining : id === 'J08' ? '● ' + span(r) : '▶ ' + duration + 's'}
      </button>
    </div>
  )
  const selector = (options: string[]) => (
    <Choose
      name={tr('단계', 'Stage', '段階')}
      value={kind}
      set={choose}
      items={options.map((x, i) => [String(i), label(x)])}
    />
  )
  if (id === 'J05') return <Weekly {...p} />
  if (id === 'J06')
    return (
      <>
        <p>
          {tr(
            '오늘만 적용 · 상한을 넘으면 녹음 전에 멈춥니다.',
            'Today only. Check limits before recording.',
            '本日のみ。録音前に上限を確認。',
          )}
        </p>
        <div className="fields">
          <Num title={noteName(top)} min={30} max={100} value={top} set={set} />
          <Num
            title={tr('학생 녹음 횟수', 'Student takes', '生徒録音回数')}
            value={max}
            min={1}
            max={500}
            set={change}
          />
        </div>
        <div className="tools">
          <button
            aria-pressed={!!limits}
            onClick={() => c.update({ limits: { day: day(), top, repeats: max } })}
          >
            ✓ {tr('오늘 적용', 'Apply today', '本日適用')}
          </button>
          <button onClick={() => c.update({ limits: undefined })}>↶</button>
          <button disabled={s.key <= -12} onClick={() => s.change(s.tempo, s.key - 1)}>
            −1
          </button>
          <button
            onClick={() => {
              s.stop()
              c.browse('J04')
            }}
          >
            {tr('쉬기', 'Rest', '休憩')}
          </button>
        </div>
      </>
    )
  if (id === 'J08')
    return (
      <>
        <Check title={tr('첫 음 제공', 'Give first note', '最初の音')} value={first} set={note} />
        <Check
          title={tr('연습 재시도 허용', 'Allow practice retries', '練習の再試行')}
          value={retryAllowed}
          set={(v) => {
            if (!prior) allow(v)
          }}
        />
        <p>
          {tr(
            '오늘 첫 실전은 I, 이후 연습은 II로 남습니다.',
            'I is today’s first run. II is practice.',
            '本日初回はI、再試行はII。',
          )}
        </p>
        {timer}
        <History p={p} rows={here} />
      </>
    )
  if (id === 'J04') {
    const steps = ['연습 전|Before|練習前', '연습 후|After|練習後', '쉬기|Rest|休憩']
    return (
      <>
        {selector(steps)}
        <div className="fields">
          <Num title={tr('편안함', 'Comfort', '楽さ')} min={1} max={5} value={comfort} set={rate} />
          <Num title={tr('노력도', 'Effort', '努力感')} min={1} max={5} value={effort} set={mark} />
        </div>
        <Field title={tr('개인 메모', 'Private note', '個人メモ')} value={text} set={write} />
        <button onClick={() => add({ tag: label(steps[+kind]), text, values: [comfort, effort] })}>
          + {date(day())}
        </button>
        <History p={p} rows={here}>
          {(e) => (
            <small>
              {new Date(e.at).toLocaleTimeString()} · {e.values?.join(' / ')}
            </small>
          )}
        </History>
      </>
    )
  }
  if (id === 'J03') {
    if (!voice) return needVoice()
    const gaps = pauses(voice.frames, r)
    return (
      <>
        <p>
          {tr(
            '멈춤은 무성 자음이나 쉼일 수 있습니다. 앞말과 다음 진입을 듣고 표시하세요.',
            'Gaps may be consonants or rests. Listen to both sides.',
            '無声子音や休止も含みます。前後を確認。',
          )}
        </p>
        {song.lyrics?.cues.map((v, i) => {
          if (!(v.breath || v.alternate) || v.t < r[0] || v.t > r[1]) return null
          const near = gaps
            .filter((g) => Math.abs(v.t - g[1]) < 0.75)
            .sort((a, b) => Math.abs(v.t - a[1]) - Math.abs(v.t - b[1]))[0]
          return (
            <div className="tool-line" key={i}>
              <strong>
                {v.text} · A {v.breath ?? '—'} · B {v.alternate ?? '—'}
              </strong>
              {near ? signed((near[1] - v.t) * 1000, ' ms') : '—'}{' '}
              {listen(voice, cut(near ?? [v.t, v.t], 0.65))}
            </div>
          )
        })}
        <Field title={tr('교정 메모', 'Correction', '修正メモ')} value={text} set={write} />
        {gaps.map((g) => (
          <div className="tools" key={g[0]}>
            {listen(voice, cut(g, 0.6))}
            {['A', 'B', '×'].map((k) => (
              <button key={k} onClick={() => add({ range: g, text, tag: k })}>
                {k}
              </button>
            ))}
          </div>
        ))}
        <History p={p} rows={here} />
      </>
    )
  }
  if (id === 'J07') {
    const input = take?.conditions?.input
    const result =
      voice && input?.agc === false && input.noise != null && input.noise < s.prefs.gate
        ? relativeLevel(voice.frames, r, s.prefs.gate)
        : undefined
    return (
      <>
        <p>
          {tr(
            '마이크 상대 레벨 · 자동 게인 또는 소음 미확인 시 비교를 쉽니다. 공기 유량은 측정하지 않습니다.',
            'Relative level only, no airflow. Check noise and AGC first.',
            '相対レベルのみ。自動ゲインと雑音を確認。流量は測りません。',
          )}
        </p>
        {result ? (
          <b>
            {result.duration.toFixed(2)} s · {result.levels.map((v) => v.toFixed(1)).join(' → ')} dBFS
          </b>
        ) : (
          go('L01')
        )}
        <div className="tools">
          {listen(voice)}
          <button onClick={() => record(p, { tag: 'ʃ' }, { intent: '무성' }, r)}>● /s/ /ʃ/</button>
          <button onClick={() => record(p, { tag: '♪' }, single, r)}>
            ● {tr('같은 박에 가사', 'Lyrics in time', '同じ拍で歌詞')}
          </button>
        </div>
      </>
    )
  }
  const stages =
    id === 'J01'
      ? ['시작 전|Warm up|開始前', '리허설 중|Rehearsal|途中', '마무리|Cool down|終了後']
      : [
          '허밍|Hum|ハミング',
          '입술 떨기|Lip trill|リップロール',
          '빨대|Straw|ストロー',
          '모음|Vowel|母音',
          '가사|Lyrics|歌詞',
        ]
  const tag = label(stages[+kind]),
    demo = c.records.find((t) => t.id === logs.find((e) => e.tag === tag && e.author === 'teacher')?.take)
  return (
    <>
      {selector(stages)}
      {id === 'J02' && (
        <div className="tools">
          {go('N053')}
          {go('N054')}
          {go('N055')}
        </div>
      )}
      {id === 'J01' && (
        <div className="tools">
          {go('N056')}
          {go('N058')}
        </div>
      )}
      {id === 'J02' && +kind === 2 && (
        <small>
          {b.entries?.find((e) => e.tool === 'N053' && e.tag === 'tube')?.text} ·{' '}
          {tr('기포음은 관찰만 합니다.', 'Bubbles observed without scoring.', '泡音は観察のみ。')}
        </small>
      )}
      <Field title={tr('환경과 지시', 'Setting and cue', '環境と指示')} value={text} set={write} />
      <Choose
        name={tr('같은 선율', 'Melody', '旋律')}
        items={drills.map((d, i) => [String(i), term(d.name)])}
        value={String(drill)}
        set={(v) => index(+v)}
      />
      <p>
        {noteName(root)} – {noteName(upper)}
      </p>
      {timer}
      <Check
        title={tr('무성 단계 · 피치 판정 끄기', 'Unvoiced · no pitch score', '無声・採点なし')}
        value={mute}
        set={quiet}
      />
      <div className="tools">
        {listen(demo, demo?.conditions?.range, tr('강사 시범', 'Teacher demo', '講師見本'))}
        {b.teacher && take && <button onClick={() => add({ tag, text, author: 'teacher' })}>+ ♪</button>}
        <button
          disabled={upper < root}
          onClick={() => {
            const song = exercise(drill, root, s.prefs.bpm, 1, false, s.prefs.a4, upper)
            c.practice(song, s.prefs.bpm)
            record(
              p,
              {
                tag,
                text: [
                  text,
                  id === 'J02' &&
                    +kind === 2 &&
                    b.entries?.find((e) => e.tool === 'N053' && e.tag === 'tube')?.text,
                ]
                  .filter(Boolean)
                  .join(' · '),
              },
              {
                intent:
                  mute || (id === 'J02' && +kind === 2)
                    ? '무성'
                    : id === 'J02' && +kind < 3
                      ? '기준음과 프레이즈'
                      : '따라 부르기',
              },
            )
          }}
        >
          ● {tag}
        </button>
        <button onClick={() => choose(String((+kind + 1) % stages.length))}>
          {tr('단계 건너뛰기', 'Skip step', '次へ')}
        </button>
      </div>
      <History p={p} />
    </>
  )
}
