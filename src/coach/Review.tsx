import { Play, Rewind, History, Headphones } from 'lucide-react'
import { Command } from '../Command.tsx'
import { takeTitle, songTitle } from '../i18n/display.ts'
import { ui, format, term, locale } from '../i18n/index.ts'
import { useAudition } from './useAudition.ts'
import { NoteReview } from './NoteReview.tsx'
import { FollowReview } from './FollowPanel.tsx'
import { lyricPhrases } from '../audio/structure.ts'
import { Boundaries } from './Boundaries.tsx'
import { Expression, SpeechReview, LeakCheck } from './Acoustics.tsx'
import { Comp } from './Comp.tsx'
import { ChainReview } from './Chain.tsx'
import { Annotations } from './Annotations.tsx'
import { Plot } from './Plot.tsx'
import { Separate } from './Separate.tsx'
import { useMemo, useState } from 'react'
import { SR, seconds, step, type Frame, type Segment, type Track } from '../audio/core.ts'
import { drillIndex } from '../audio/exercises.ts'
import { guideNotes } from '../phrase.ts'
import { coaching, genres, isModel, sameTake } from './book.ts'
import { title } from './tools/catalog.ts'
import { NoteCount } from './tools/Count.tsx'
import { corrected, describe, transitions, comparison, type Edit } from './analysis.ts'
import { Box, Field, Num, Pick, type Props } from './fields.tsx'
import { stamp } from './SongPractice.tsx'
import { MediaNotes } from './MediaNotes.tsx'
import { single } from './session.ts'
import { evaluate } from './performance.ts'
import type { Summary } from '../history.ts'
export const timeOf = (r: Summary) => new Date(r.created).toLocaleString(locale)
const value = (v: number, unit: string, places = 0) =>
  Number.isFinite(v) ? v.toFixed(places) + term(unit) : '—'
function Progress({ s }: Props) {
  const c = s.coach,
    now = s.current
  if (!now || isModel(now)) return null
  const same = c.records.filter((r) => sameTake(r, now))
  const week = now.created - 7 * 86400000
  const last = same
    .filter((r) => r.created < now.created && Math.abs(r.created - week) < 3.5 * 86400000)
    .sort((a, b) => Math.abs(a.created - week) - Math.abs(b.created - week))[0]
  return (
    <Box
      collapsible
      title={ui('같은 조건으로 다시 듣기')}
      detail={ui(
        '곡, 범위, 키, 속도, 역할, 의도, 기준음, 입력 설정, 반주·가이드와 수정 이력이 같은 녹음만 표시합니다.',
      )}
    >
      {[same.at(-1), last, now].map((r, i) => (
        <div className="coach-item" key={i}>
          <b>{term(['첫날', '지난주', '현재'][i])}</b>
          {r ? (
            <button onClick={() => s.recall(r)}>
              {timeOf(r)} · {r.coverage == null ? ui('비교 대기') : format('비교 {}%', r.coverage)} /{' '}
              {r.match == null || (r.coverage ?? 0) < 55
                ? ui('일치율 보류')
                : ui('일치') + ' ' + r.match + '%'}
            </button>
          ) : (
            <span>{ui('같은 조건의 기록 없음')}</span>
          )}
        </div>
      ))}
      <p>
        {now.goal}　{term(now.conditions?.support)}　{term(now.conditions?.aid)}　
        {now.conditions?.instruction}
      </p>
      {now.conditions?.plan && (
        <p>
          {ui('숨 계획')} {now.conditions.plan}
        </p>
      )}
      {now.goal && (
        <details>
          <summary>{ui('같은 목표의 실전과 다른 곡 적용')}</summary>
          <p>{ui('도움이나 곡이 달라 귀로만 비교합니다.')}</p>
          {c.records
            .filter(
              (t) =>
                !isModel(t) &&
                t.id !== now.id &&
                t.goal === now.goal &&
                (t.source !== now.source ||
                  t.role === '실전' ||
                  t.conditions?.support === '무반주' ||
                  t.conditions?.support === '반주만'),
            )
            .map((t) => (
              <button key={t.id} onClick={() => void s.recall(t, false, true)}>
                {takeTitle(t)} · {term(t.conditions?.support)} · {timeOf(t)}
              </button>
            ))}
        </details>
      )}
    </Box>
  )
}
function Rubric({ s, range }: Props & { range: Segment }) {
  const c = s.coach,
    b = c.book,
    r = s.current!
  const [genre, select] = useState(b.genre),
    [purpose, set] = useState(r.goal || b.target),
    [grades, grade] = useState<string[]>([])
  return (
    <Box title={ui('강사 평가표')} detail={ui('선택한 구간을 근거로 보관합니다.')}>
      <div className="fields">
        <Pick
          title={ui('장르·훈련')}
          value={genre}
          items={Object.keys(genres)}
          set={(v) => {
            select(v)
            grade([])
          }}
        />
        <Field title={ui('과제 목적')} value={purpose} set={set} />
      </div>
      <div className="fields">
        {genres[genre].map((title, i) => (
          <Pick
            key={title}
            title={term(title)}
            value={grades[i] ?? '확인 전'}
            set={(v) => {
              const copy = [...grades]
              copy[i] = v
              grade(copy)
            }}
            items={[
              '확인 전',
              '이번 과제에서 제외',
              '다시 시도',
              '도움받아 재현',
              '혼자 재현',
              '새 곡에 적용',
            ]}
          />
        ))}
      </div>
      <Command
        symbol="save"
        label={ui('구간 평가 저장')}
        onClick={() =>
          c.update({
            marks: [
              {
                take: r.id,
                range,
                genre,
                purpose,
                grades: genres[genre].map((k, i) => k + ' · ' + (grades[i] ?? '확인 전')),
              },
              ...b.marks,
            ],
          })
        }
      />
      {b.marks
        .filter((m) => m.take === r.id)
        .map((m, i) => (
          <div key={i}>
            <button onClick={() => s.setLoop(m.range, true)}>
              {term(m.genre)}　{m.purpose} · {stamp(m.range)}
            </button>
            <p>
              {m.grades
                .map((g) =>
                  g
                    .split(' · ')
                    .map((x) => term(x))
                    .join(' · '),
                )
                .join(' / ')}
            </p>
          </div>
        ))}
    </Box>
  )
}
export function Review({ s }: Props) {
  // Playback cursors subscribe to the transport themselves. Edits, changes
  // of take and live analysis still invalidate the full review.
  const student = s.song.student
  return useMemo(() => {
    if (student) return <TakeReview s={s} student={student} />
    return (
      <Box title={ui('복습할 소리 선택')} detail={ui('먼저 한 번 녹음하거나 레슨 기록을 열어 주세요.')}>
        <Command symbol="open" label={ui('지난 녹음 찾기')} onClick={() => s.open('records')} />
        <button onClick={() => s.coach.show('훈련')}>{ui('교대 훈련')}</button>
      </Box>
    )
  }, [s, student, s.stateRevision, locale, s.countIn, s.duration, s.liveOn ? s.revision : null])
}
function TakeReview({ s, student }: Props & { student: Track }) {
  const c = s.coach,
    b = c.book,
    r = s.current,
    conditions = s.conditions
  const full = (): Segment =>
    s.demo ? [student.start, Math.min(s.duration, student.start + student.samples.length / SR)] : c.range
  const [range, move] = useState<Segment>(full)
  const [lanes, setLanes] = useState(false)
  const [basis, setBasis] = useState('가이드')
  const [action, set] = useState<Edit['action']>('제외'),
    [n, change] = useState(60)
  const [level, view] = useState(drillIndex(s.song) === 4)
  const [rubric, grade] = useState(false)
  const [selected, choose] = useState(-1)
  const edits = r?.edits
  const [before, inspect] = useState(false)
  const changed = edits?.some((e) => e.action !== '확인' && e.action !== '보류')
  const original = !!changed && before
  const observed = original ? undefined : edits
  const a = conditions?.a4 ?? s.prefs.a4
  const guide = s.song.guide
  const voice = useMemo(
    () => (conditions?.mixed ? [] : corrected(student.frames, observed ?? [], false, a)),
    [student, observed, a, conditions?.mixed],
  )
  const comparing = basis === '비교 녹음' && !!s.comparison
  const record = s.comparison ? c.related.find((t) => t.id === c.referenceId) : undefined
  const aligned = !!record && !record.conditions?.mixed
  const ref = comparing ? s.comparison : guide
  const other = useMemo(
    () =>
      corrected(
        s.comparison?.frames ?? [],
        [...(record?.edits ?? []), ...(observed?.filter((e) => e.action === '제외') ?? [])],
        false,
        record?.conditions?.a4 ?? a,
      ),
    [s.comparison, record, observed, a],
  )
  const target = useMemo(
    () => (comparing ? (aligned ? other : []) : corrected(guide?.frames ?? [], observed ?? [], true, a)),
    [comparing, aligned, other, guide, observed, a],
  )
  const allNotes = useMemo(() => guideNotes(target, a), [target, a])
  const notes = useMemo(() => allNotes.filter((x) => x.end >= range[0] && x.t < range[1]), [allNotes, range])
  const noteOptions = useMemo(
    () =>
      notes.map((x, i) => (
        <option key={i} value={i}>
          {seconds(x.t, true)} · {x.text}
        </option>
      )),
    [notes],
  )
  const phrases = useMemo(
    () => lyricPhrases(s.song.lyrics?.cues ?? [], target, s.duration),
    [s.song.lyrics, target, s.duration],
  )
  const [page, turn] = useState(0)
  const index = page < phrases.length ? page : 0
  const note = notes[selected]
  const section: Segment = note ? [Math.max(range[0], note.t), Math.min(note.end + step, range[1])] : range
  const [from, to] = section
  const m = useMemo(
    () => describe(voice, target, [from, to], conditions?.gate ?? s.prefs.gate),
    [voice, target, from, to, conditions, s.prefs.gate],
  )
  const evidence = useMemo(
    () =>
      comparing && conditions
        ? {
            ...conditions,
            checked: conditions.checked && !!record?.conditions?.checked,
            freeTime: conditions.freeTime || !!record?.conditions?.freeTime,
          }
        : conditions,
    [conditions, comparing, record],
  )
  const result = useMemo(
    () => evaluate(voice, target, [from, to], evidence, observed),
    [voice, target, from, to, evidence, observed],
  )
  const changes = useMemo(() => transitions(voice, [from, to]), [voice, from, to])
  const stats = result.stats
  const observation = result.summary
  const v = m.vibrato
  const drill = drillIndex(s.song)
  const takes = c.overlapping(section).filter((t) => t.id !== r?.id)
  const model = takes.find(isModel),
    prev = takes.find((t) => !isModel(t) && (!r || t.created < r.created))
  const audition = useAudition(s, section, basis)
  const same = r
    ? takes.filter((t) => t.created < r.created && sameTake(t, r)).sort((a, b) => a.created - b.created)
    : []
  const first = same[0]
  const previous = same.at(-1)
  const retry = (cut: Segment = section) => {
    s.stop()
    audition.cancel()
    s.setLoop(cut, true)
    if (conditions?.speech) c.start({ ...single, intent: '말소리', speech: conditions.speech })
    else if (!s.free) c.start({ ...single, reviewCriteria: conditions?.criteria, intent: conditions?.intent })
    else s.play('record')
  }
  const pitch =
    conditions?.criteria?.mode !== 'rhythm' &&
    !conditions?.mixed &&
    (conditions?.intent ?? b.intent) === '따라 부르기' &&
    (!s.comparison || basis !== '비교 녹음' || c.related.some((t) => t.id === c.referenceId))
  const timing =
    conditions?.criteria?.mode !== 'pitch' &&
    conditions?.checked &&
    !conditions.freeTime &&
    (!comparing || (evidence?.checked && !evidence.freeTime))
  const canInspect = !!ref && !!result.notes.length && !conditions?.mixed
  const rows: [string, Frame[]][] = [[ui('목표'), target]]
  if (s.comparison && aligned && !comparing) rows.push([c.comparisonName || ui('직전'), other])
  rows.push([ui(s.demo ? '예시' : '현재'), voice])
  const dynamics = m.levels.map((l) => value(l, ' dBFS')).join(' → ')
  const details = [
    format('유성 구간 {} · 끝 변화 {}', value(m.duration, '초', 2), value(m.end, ' ct')),
    ui('상행·하행 같은 음을 선택해 중심을 비교하세요.'),
    ui('도약 직후 편차') + ' ' + value(m.contour[0], ' ct'),
    format(
      '유지 {} · 중앙 80% 폭 {} · 끝 변화 {}',
      value(m.duration, '초', 2),
      value(m.spread, ' ct'),
      value(m.end, ' ct'),
    ),
    ui('처음 → 중간 → 끝') + '　' + dynamics,
    v
      ? format(
          '진동 {} · 전체 폭 {} · 시작 약 {} · 기울기 {}',
          value(v.rate, ' Hz', 2),
          value(v.width, ' ct'),
          seconds(v.onset, true),
          value(v.slope, ' ct/s'),
        )
      : ui('연속된 진동을 확인할 수 없습니다.'),
    ui('중간 편차') + ' ' + value(m.contour[1], ' ct'),
    format('스펙트럼 중심 {} · 모음 전환 전후를 비교하세요.', value(m.center, ' Hz')),
  ]
  const path = drill >= 0 ? drill : 1
  return (
    <>
      {s.song.follow && <FollowReview s={s} map={s.song.follow} key={s.current?.id ?? s.song.uid} />}
      <ChainReview s={s} />
      <SpeechReview s={s} voice={voice} section={section} />
      <Box
        title={
          s.demo ? ui('합성 예시 비교') : (term(r?.role) || ui('가져온 보컬')) + ' · ' + songTitle(s.song)
        }
        detail={stamp(section) + '　/　' + c.key + ui('키 ·') + ' ' + c.tempo.toFixed(2) + '×'}
      >
        <div className="tools audition-tools">
          {conditions?.plan && (
            <b>
              {ui('숨 계획')} {conditions.plan}
            </b>
          )}
          {model && (
            <button
              aria-label={ui('시범 듣기')}
              aria-pressed={audition.playing === '시범'}
              onClick={() => audition.play('시범', model, section)}
            >
              <Headphones />
              {term('시범')}
            </button>
          )}
          {first && first.id !== prev?.id && (
            <button
              aria-label={ui('첫 시도 듣기')}
              aria-pressed={audition.playing === '첫 시도'}
              onClick={() => audition.play('첫 시도', first, section)}
            >
              <Rewind />
              {term('첫 시도')}
            </button>
          )}
          {prev && (
            <button
              aria-label={ui('직전 듣기')}
              aria-pressed={audition.playing === '직전'}
              onClick={() => audition.play('직전', prev, section)}
            >
              <History />
              {term('직전')}
            </button>
          )}
          <button
            aria-label={ui('현재 듣기')}
            aria-pressed={audition.playing === '현재'}
            onClick={() => audition.play('현재', student, section)}
          >
            <Play />
            {term('현재')}
          </button>
          {r && !s.demo && (
            <button
              onClick={() => {
                s.stop()
                c.browse('N131', section)
              }}
            >
              {title('N131')}
            </button>
          )}
          {s.mode && <Command symbol="stop" label={ui('재생 중지')} onClick={() => s.stop()} />}
          <Command symbol="mic" label={ui('다시 부르기')} className="primary" onClick={() => retry()} />
        </div>
        {s.comparison && (
          <small>
            {term(c.comparisonName) || ui('이전 녹음')} ·{' '}
            {c.related.some((t) => t.id === c.referenceId)
              ? ui('곡·키·속도 일치')
              : ui('입력 조건 또는 곡 확인 필요')}
          </small>
        )}
        {takes.length > 0 && (
          <label>
            {ui('비교할 녹음')}
            <select
              aria-label={ui('비교할 녹음')}
              value=""
              onChange={(e) => {
                const row = takes.find((t) => t.id === e.target.value)
                if (row) void c.reference(row).catch(s.error)
              }}
            >
              <option value="">{ui('같은 곡·키·속도에서 선택')}</option>
              {takes.map((t) => (
                <option key={t.id} value={t.id}>
                  {term(t.role)} {t.conditions?.plan && ui('숨') + ' ' + t.conditions.plan} · {timeOf(t)}
                </option>
              ))}
            </select>
          </label>
        )}
        {s.comparison && (
          <Pick title={ui('복습 기준')} value={basis} set={setBasis} items={['가이드', '비교 녹음']} />
        )}
        <div className="tools">
          {canInspect && (
            <button
              aria-pressed={!level && !lanes}
              onClick={() => {
                view(false)
                setLanes(false)
              }}
            >
              {ui('음표 복습')}
            </button>
          )}
          <button
            aria-pressed={!level && (!canInspect || lanes)}
            onClick={() => {
              view(false)
              setLanes(true)
            }}
          >
            {ui('음높이')}
          </button>
          <button aria-pressed={level} onClick={() => view(true)}>
            {ui('강약')}
          </button>
        </div>
        {changed && (
          <div className="tools">
            <button
              aria-pressed={original}
              onClick={() => {
                audition.cancel()
                inspect(true)
                choose(-1)
              }}
            >
              {ui('수정 전 추정')}
            </button>
            <button
              aria-pressed={!original}
              onClick={() => {
                audition.cancel()
                inspect(false)
                choose(-1)
              }}
            >
              {ui('수정 반영')}
            </button>
            <small>
              {original ? ui('수정 전 추정값을 보고 있습니다.') : ui('분석 수정이 반영됐습니다.')}{' '}
              {ui('재생은 원음입니다.')}
            </small>
          </div>
        )}
        {canInspect && !level && !lanes ? (
          <NoteReview
            key={String(comparing) + (r?.id ?? s.song.uid)}
            s={s}
            voice={voice}
            target={target}
            reference={ref}
            guide={!comparing}
            range={section}
            prior={!comparing && record && r && sameTake(record, r) ? other : undefined}
            result={result}
            pitch={pitch}
            original={original}
            previous={comparing ? undefined : previous}
            first={comparing ? undefined : first}
            audition={audition}
            retry={retry}
            select={(cut) => {
              move(cut)
              choose(-1)
            }}
          />
        ) : (
          <Plot data={rows} range={section} level={level} />
        )}
        {(selected >= 0 || from !== full()[0] || to !== full()[1]) && (
          <button
            onClick={() => {
              move(full())
              choose(-1)
            }}
          >
            {ui('원래 검토 범위로')}
          </button>
        )}
        {!!phrases.length && (
          <details>
            <summary>
              {ui('가사 구절별 비교 ·')} {phrases.length}
              {ui('개')}
            </summary>
            <p>
              {ui(
                '숨표와 가이드 공백으로 나눈 구간입니다. 선택 후 위에서 듣거나 다시 부르세요. 비교 범위가 55% 미만이면 일치율을 보류합니다.',
              )}
            </p>
            {phrases.slice(index, index + 8).map((p, i) => {
              const m = comparison(voice, target, a, p.range)
              const note = !pitch
                ? '청취로 확인'
                : m.reason
                  ? m.reason
                  : m.match == null
                    ? '측정 대기'
                    : format('일치 {}% · 평균 절대 차 {} ct', m.match, Math.round(m.error ?? 0))
              return (
                <div key={i} className="coach-item">
                  <button
                    aria-pressed={p.range[0] === from && p.range[1] === to}
                    onClick={() => {
                      move(p.range)
                      choose(-1)
                    }}
                  >
                    {seconds(p.range[0], true)}　{p.name}
                  </button>
                  <small>
                    {format('비교 {}%', m.coverage ?? '—')}　{note}
                  </small>
                </div>
              )
            })}
            <div className="tools">
              {index > 0 && <button onClick={() => turn(index - 8)}>{ui('앞 구절')}</button>}
              {index + 8 < phrases.length && (
                <button onClick={() => turn(index + 8)}>{ui('다음 구절')}</button>
              )}
            </div>
          </details>
        )}
        <div className="fields">
          {[0, 1].map((i) => (
            <Num
              title={i ? ui('검토 끝 (초)') : ui('검토 시작 (초)')}
              key={i}
              min={i ? range[0] + 0.08 : 0}
              max={i ? s.duration : range[1] - 0.08}
              step={0.01}
              value={range[i]}
              set={(v) => {
                move(i ? [range[0], v] : [v, range[1]])
                choose(-1)
              }}
            />
          ))}
        </div>
        {notes.length > 0 && (
          <label>
            {ui('음표별로 듣기')}
            <select
              aria-label={ui('음표별로 듣기')}
              value={selected}
              onChange={(e) => choose(+e.target.value)}
            >
              <option value={-1}>{ui('선택한 구간 전체')}</option>
              {noteOptions}
            </select>
          </label>
        )}
        {r && <LeakCheck key={r.id} s={s} />}
        {r && !conditions?.mixed && (
          <Expression
            s={s}
            voice={voice}
            section={section}
            audition={audition}
            select={(v) => {
              move(v)
              choose(-1)
            }}
          />
        )}
        <button onClick={() => s.setLoop(section, true)}>{ui('연습실에서 이 구간 확대')}</button>
        <Annotations
          s={s}
          range={section}
          set={(r) => {
            move(r)
            choose(-1)
          }}
        />
      </Box>
      <Comp s={s} range={section} />
      <Box
        collapsible={!conditions?.mixed}
        title={drill >= 0 ? songTitle(s.song) + ' ' + ui('복습') : ui('구간별 관찰')}
      >
        {conditions?.mixed && (
          <p>
            {ui(
              '여러 목소리가 함께 녹음되어 개인 평가는 보류합니다. 따로 녹음한 파일은 성부별 리허설에서 비교하세요.',
            )}
          </p>
        )}
        {!conditions?.mixed && (
          <>
            {drill >= 0 && (
              <>
                <b>
                  {(path === 2 || path === 6) && (!pitch || stats.reason)
                    ? term(stats.reason) || ui('청취로 확인')
                    : term(details[path])}
                </b>
                <p>{term(coaching[path])}</p>
              </>
            )}
            <div className="measurements">
              <div>
                <small>
                  {ui('비교한 범위')}
                  {'　'}
                  {stats.total} / {stats.targets}
                </small>
                <b>{stats.coverage == null ? '—' : stats.coverage + '%'}</b>
              </div>
              <div>
                <small>{v || drill === 5 ? ui('음정 중심 편차') : ui('비교 범위 안 ±50 ct')}</small>
                <b>
                  {pitch && stats.reason
                    ? term(stats.reason)
                    : pitch && (v || drill === 5)
                      ? value(observation.centers ?? NaN, ' ct')
                      : pitch && stats.match != null
                        ? stats.match + '%'
                        : ui('판정 보류')}
                </b>
              </div>
              <div>
                <small>{ui('유성 시작 차이')}</small>
                <b>
                  {stats.reason
                    ? term(stats.reason)
                    : timing
                      ? value(m.entry, ' ms')
                      : conditions?.freeTime
                        ? ui('자유 박자')
                        : ui('지연 미확인')}
                </b>
              </div>
              <div>
                <small>{ui('유성 길이 차이')}</small>
                <b>
                  {term(stats.reason) ||
                    (conditions?.freeTime ? ui('자유 박자') : value(m.deltaDuration, '초', 2))}
                </b>
              </div>
            </div>
            {pitch && !stats.reason && (
              <p>
                {ui('진입 · 중간 · 끝')}
                {'　'}
                {m.contour.map((x) => value(x, ' ct')).join(' → ')}
              </p>
            )}
            <p>
              {ui('음량')}
              {'　'}
              {term(dynamics)}
            </p>
            <p>
              {ui('음높이 가운데 80%의 폭')} {value(m.spread, ' ct')} {ui('· 끝과 중앙 차이')}{' '}
              {value(m.end, ' ct')} {ui('· 스펙트럼 중심')} {value(m.center, ' Hz')}
            </p>
            <p>
              {ui('소리 감지')} {value(m.attack, '초', 2)} {ui('· 유성 시작')} {value(m.vowel, '초', 2)}{' '}
              {ui('· 자음과 모음 경계는 직접 듣고 확인하세요.')}
            </p>
            {s.song.lyrics && !s.demo && !conditions?.mixed && (
              <>
                <button onClick={() => void s.diction(true)}>{ui('내 녹음 발음 자동 정렬')}</button>
                {s.song.lyrics.cues.map((cue, i) => {
                  const d = student.diction?.[i]
                  if (!d || d.vowel == null || d.vowel < from || d.vowel >= to) return null
                  const reference = cue.vowel ?? cue.alignment?.vowel
                  return (
                    <div className="coach-item" key={i}>
                      <button
                        onClick={() =>
                          s.setLoop(
                            [
                              Math.max(0, (d.consonant ?? d.vowel!) - 0.12),
                              Math.min(s.duration, (d.coda ?? d.vowel!) + 0.24),
                            ],
                            true,
                          )
                        }
                      >
                        {cue.text} /{d.phones}
                        {ui('/ 반복')}
                      </button>
                      <small>
                        {ui('첫 자음')} {d.consonant == null ? '—' : seconds(d.consonant, true)}{' '}
                        {ui('· 모음')} {seconds(d.vowel, true)} {ui('· 끝 자음')}{' '}
                        {d.coda == null ? '—' : seconds(d.coda, true)}
                        {timing &&
                          reference != null &&
                          ' ' + ui('· 모음 차이') + ' ' + Math.round((d.vowel - reference) * 1000) + ' ms'}
                      </small>
                    </div>
                  )
                })}
              </>
            )}
            {drill !== 5 && <p>{term(details[5])}</p>}
            {r && changes.length > 0 && (
              <details>
                <summary>
                  {ui('음색이 달라진 후보')} {changes.length}
                  {ui('곳')}
                </summary>
                <p>
                  {ui(
                    '비슷한 음높이에서 스펙트럼 중심과 대역 비율이 함께 변한 곳입니다. 음역 전환 여부는 직접 들어 보세요.',
                  )}
                </p>
                {changes.map((v) => {
                  const cut: Segment = [Math.max(from, v.t - 0.32), Math.min(to, v.t + 0.32)]
                  const text = seconds(v.t, true) + ' · 2–4 kHz ' + v.ring + '%p · 4–8 kHz ' + v.air + '%p'
                  const saved = b.comments.find(
                    (x) => x.take === r.id && x.author === '신호에서 본 변화' && x.text === text,
                  )
                  return (
                    <div className="coach-item" key={v.t}>
                      <button
                        aria-pressed={audition.playing === text}
                        onClick={() => audition.play(text, student, cut)}
                      >
                        {format('{} 듣기', text)}
                      </button>
                      <button
                        disabled={!!saved}
                        onClick={() =>
                          c.update({
                            comments: [
                              {
                                id: crypto.randomUUID(),
                                take: r.id,
                                range: cut,
                                author: '신호에서 본 변화',
                                text,
                              },
                              ...b.comments,
                            ],
                          })
                        }
                      >
                        {saved ? ui('표시됨') : ui('신호 변화 기록')}
                      </button>
                    </div>
                  )
                })}
              </details>
            )}
            <small>
              {ui('배음 후보·낮은 확신·무성음은 음정 비교에서 제외합니다.')}{' '}
              {m.estimated > 0 && format('보정 확신값이 없는 유성 프레임 {}개 포함.', m.estimated) + ' '}
              {ui('음색·비브라토는 긴 음 하나를 선택해 보세요.')}
            </small>
          </>
        )}
        <div className="tools">
          <button
            onClick={() => {
              s.stop()
              s.layout = 'spectrum'
              s.setLoop(section, true)
            }}
          >
            {ui('같은 축으로 FFT 비교')}
          </button>
          {!s.demo && !conditions?.mixed && (
            <button onClick={() => s.reanalyze()}>{ui('기기에서 정밀 재분석')}</button>
          )}
        </div>
      </Box>
      {r && !conditions?.mixed && target.length > 0 && (
        <Box
          collapsible
          title={ui('가창 분석 · 음표별 근거')}
          detail={ui(
            '음정 중심과 진입, 끝음, 길이는 대응한 음표의 절대 차이 중앙값입니다. 강약은 음표 사이의 상대적인 변화만 비교합니다.',
          )}
        >
          <NoteCount score={observation.assessment} />
          <p>
            {ui('목표')} {observation.targets}
            {ui('음 중')} {observation.matched}
            {ui('음 대응 · 불확실한 프레임')} {observation.uncertain}
            {ui('개 · 피크가 −0.2 dBFS 이상인 프레임')} {observation.clip}
            {ui('개')}
          </p>
          {!result.stable ? (
            <p>{ui('비교 범위가 55% 미만이거나 음표 대응·입력 상태가 불충분해 종합 관찰을 보류합니다.')}</p>
          ) : (
            <>
              <div className="measurements">
                {[
                  ['음정 중심', pitch ? observation.centers : undefined, ' ct'],
                  ['진입', timing ? observation.entry : undefined, ' ms'],
                  ['끝음', timing ? observation.release : undefined, ' ms'],
                  ['유성 길이', observation.length, ' ms'],
                  ['강약 상관', observation.shape, ''],
                ].map(([label, v, unit]) => (
                  <div key={label}>
                    <small>{term(String(label))}</small>
                    <b>{typeof v === 'number' ? v.toFixed(unit ? 0 : 2) + String(unit) : '—'}</b>
                  </div>
                ))}
              </div>
              <small>
                {ui(
                  '강약 상관은 −1부터 +1까지입니다. 강약 변화가 있는 네 음 이상에서 표시합니다. 감정과 발음의 적절성은 강사 평가표에서 확인하세요.',
                )}
              </small>
            </>
          )}
        </Box>
      )}
      <Separate s={s} />
      {r && (
        <>
          {!conditions?.mixed && !original && (
            <Boundaries
              key={r.id + String(comparing) + range.join('/')}
              s={s}
              voice={voice}
              guide={basis === '가이드' ? target : []}
              goals={!note && basis === '가이드' ? result.notes : undefined}
              audition={audition}
              range={range}
            />
          )}
          <Box
            collapsible
            title={ui('분석 기준 수정')}
            detail={ui(
              '원음과 추정값은 보존됩니다. 선택한 검토 범위에만 적용하며 기록의 일치율은 곡 가이드로 다시 계산합니다.',
            )}
          >
            <div className="fields">
              <Pick
                title={ui('변경')}
                items={['제외', '목표음', '목표 옥타브', '내 옥타브']}
                value={action}
                set={(v) => {
                  set(v as Edit['action'])
                  change(v === '목표음' ? 60 : 1)
                }}
              />
              {action === '목표음' ? (
                <Num title={ui('목표 MIDI 음')} value={n} set={change} min={24} max={100} />
              ) : (
                action !== '제외' && (
                  <Pick
                    title={ui('방향')}
                    value={n === 1 ? '올리기' : '내리기'}
                    items={['올리기', '내리기']}
                    set={(v) => change(v === '올리기' ? 1 : -1)}
                  />
                )
              )}
            </div>
            {original && <button onClick={() => inspect(false)}>{ui('수정 반영 화면에서 계속 편집')}</button>}
            <button
              disabled={original || (comparing && action.startsWith('목표'))}
              onClick={() => s.revise([...(edits ?? []), { range: section, action, value: n }])}
            >
              {ui('선택 범위에 적용')}
            </button>
            {comparing && action.startsWith('목표') && (
              <small>{ui('목표음 수정은 가이드를 기준으로 선택하세요.')}</small>
            )}
            {edits?.map((e, i) => (
              <div key={i} className="coach-item">
                <span>
                  {stamp(e.range)} · {term(e.action)}{' '}
                  {['제외', '확인', '보류', '목표 음표', '내 음표'].includes(e.action) ? '' : e.value}
                </span>
                <Command
                  symbol="cancel"
                  label={ui('수정 취소')}
                  onClick={() => {
                    inspect(false)
                    void s.revise(edits.filter((x) => x !== e))
                  }}
                />
              </div>
            ))}
          </Box>
          <Box title={ui('구간 피드백')}>
            <button onClick={() => c.update({ pinned: r.id })}>
              {b.pinned === r.id ? ui('대표본으로 선택됨') : ui('대표 녹음으로 선택')}
            </button>
            <MediaNotes s={s} range={section} />
            <button onClick={() => grade(!rubric)}>
              {ui('강사 평가표')} {rubric ? ui('접기') : ui('열기')}
            </button>
          </Box>
          {rubric && <Rubric s={s} range={section} />}
          <Progress s={s} />
        </>
      )}
      <button onClick={() => c.show('레슨')}>{ui('레슨과 과제 제출')}</button>
    </>
  )
}
