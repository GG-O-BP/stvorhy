import { DrillScore } from '../PracticeIndex.tsx'
import { Command } from '../Command.tsx'
import { pendingVideos } from './next/lessonFlow.ts'
import { tr } from './tools/catalog.ts'
import { ui, term, profileName, calendar, localDay } from '../i18n/index.ts'
import { Synthesis, Spoken } from './Acoustics.tsx'
import { attemptCount, nextAssignment } from './submissions.ts'
import { Study } from './Study.tsx'
import { Course } from './Course.tsx'
import { Duo } from './Duo.tsx'
import { Meter } from './Pulse.tsx'
import { Journal } from './Journal.tsx'
import { Tanpura } from './Drone.tsx'
import { Sight } from './Sight.tsx'
import { Keyboard } from './Keyboard.tsx'
import { keyNames } from './keys.ts'
import { GroovePanel } from './Groove.tsx'
import { Demonstrations } from './Demonstrations.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DelayTrace } from './DelayTrace.tsx'
import { adapt } from './performance.ts'
import { drills, exercise } from '../audio/exercises.ts'
import { freq, noteName, seconds, clamp } from '../audio/core.ts'
import { currentCue } from '../phrase.ts'
import { routine, coaching, type Pattern } from './book.ts'
import { Ear } from './Ear.tsx'
import { Memory } from './Memory.tsx'
import { patternDefault, piano, sequence, rootAt } from './piano.ts'
import { recommend, tessitura, percentile } from './analysis.ts'
import { Repetition } from './SongPractice.tsx'
import { Box, Field, Num, Pick, Check, revealSection, type Props } from './fields.tsx'
import { ScoreFiles } from './notation.tsx'
const label = (v: number[]) => v.map(noteName).join(' – ')
export function Today({ s }: Props) {
  const c = s.coach,
    b = c.book
  const measurement = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!c.focusCalibration) return
    const frame = requestAnimationFrame(() => {
      c.focusCalibration = false
      revealSection(measurement.current)
      measurement.current?.focus({ preventScroll: true })
      measurement.current?.closest('.coach-box')?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [c])
  const p = s.prefs,
    t = s.conditions?.mixed ? [] : (s.song.student?.frames ?? [])
  const measured = useMemo(() => !s.demo && tessitura(t, p.a4), [s.demo, t, p.a4])
  const g = s.song.guide?.frames ?? [],
    used = useMemo(() => tessitura(g, p.a4), [g, p.a4])
  const rec = useMemo(() => b.comfort && recommend(g, b.comfort, p.a4, c.key), [g, b.comfort, p.a4, c.key])
  const cues = s.song.lyrics?.cues ?? []
  const [problem, write] = useState('')
  const plan = b.adaptive !== false ? adapt(b, c.records, p.bpm) : undefined
  const begin = (drill: number) => {
    if (drill < 0) return c.before ? c.before() : c.show('곡 연습')
    if (!plan) return c.drill(drill)
    const rounds = drill === b.focus ? plan.rounds : 1
    const ceiling = plan.limit[1]
    const root = clamp(
      plan.root,
      plan.limit[0],
      Math.max(plan.limit[0], ceiling - Math.max(...drills[drill].seq)),
    )
    c.practice(exercise(drill, root, plan.bpm, rounds, false, p.a4, ceiling), plan.bpm)
  }
  const latest = c.records.find((r) => r.id === b.pinned) ?? c.records[0]
  const next = nextAssignment(b.tasks, c.records, b.teacher)
  const selected = next?.task
  const prompts = pendingVideos(b, c.records).filter((v) => (b.teacher ? !!v.done && !v.done.done : !v.done))
  const visit = () => {
    if (!next) return
    if (next.record) return void s.recall(next.record)
    if (next.practice) return void c.openTask(next.task).catch(s.error)
    c.assignmentDesk(next.task)
  }
  return (
    <>
      <div className="coach-hero">
        <small>
          {profileName(c.profile)}　/　{b.teacher ? ui('강사 보기') : ui('개인 연습')}
        </small>
        {(selected?.goal || b.target) && <h3>{selected?.goal || b.target}</h3>}
        {selected && next && (
          <div className="lesson-next">
            <small>
              {selected.due ? ui('마감') + ' ' + selected.due : ui('기한 없음')}　·　
              {next.count != null
                ? attemptCount(selected, next.count)
                : b.teacher
                  ? ui('학생 질문')
                  : ui('강사 답변')}
            </small>
            {next.detail && <p>{next.detail}</p>}
          </div>
        )}
        <div className="tools">
          {selected && (
            <button className="primary" onClick={visit}>
              {term(next?.action)}
            </button>
          )}
          {selected && (
            <button
              onClick={() => {
                c.drafts.set('preflight-task', selected.id)
                c.browse('N128')
              }}
            >
              {tr('오프라인 자료 점검', 'Check offline materials', 'オフライン資料確認')}
            </button>
          )}
          {latest && (
            <Command
              symbol="open"
              label={ui('지난 녹음 열기')}
              onClick={() => s.recall(latest, false, true)}
            />
          )}
          <Command
            symbol="mic"
            label={ui('자유 녹음')}
            onClick={() => {
              s.reset()
              s.goal = b.target
              s.play('record')
            }}
          />
          <Command symbol="person" label={ui('수강생 변경')} onClick={() => s.open('profiles')} />
        </div>
      </div>
      {prompts.length > 0 && (
        <Box
          collapsible={false}
          title={
            (b.teacher
              ? tr('영상 답변 확인', 'Review video responses', '動画の返信を確認')
              : tr('오늘 남은 영상 질문', 'Video prompts left today', '今日の動画質問')) +
            ' · ' +
            prompts.length
          }
        >
          {prompts.map(({ q }) => (
            <button
              key={q.id}
              onClick={() => {
                c.drafts.set('video-prompt', q.id)
                c.browse('N114')
              }}
            >
              ▶ {seconds(q.value!, true)} · {q.text}
            </button>
          ))}
        </Box>
      )}
      <Journal s={s} />
      <Course s={s} />
      <Study s={s} />
      <Box title={ui('오늘의 목표')}>
        <Field title={ui('한 가지 바꿔 볼 소리')} value={b.target} set={(target) => c.update({ target })} />
        <div className="fields">
          <Pick
            title={ui('현재 수준')}
            items={['입문', '기초', '중급', '고급', '전문']}
            value={b.level}
            set={(level) => c.update({ level })}
          />
          <Num
            title={ui('연습 시간 (분)')}
            min={3}
            max={120}
            value={b.minutes}
            set={(minutes) => c.update({ minutes })}
          />
        </div>
        <Pick
          title={ui('집중할 기술')}
          items={drills.map((d) => d.name)}
          value={drills[b.focus].name}
          set={(name) => c.update({ focus: drills.findIndex((d) => d.name === name) })}
        />
        <Check
          title={ui('같은 조건의 녹음으로 다음 훈련 조절')}
          value={!!plan}
          set={(adaptive) => c.update({ adaptive })}
        />
        {plan && (
          <div className="plan-note">
            <b>
              {noteName(plan.root)} · {plan.bpm} BPM · {plan.rounds}
              {ui('회')}
            </b>
            <p>
              {term(plan.message)} {plan.shorten && ui('편한 음역에 들어가는 음만 연주합니다.')}
            </p>
          </div>
        )}
        {routine(b).map((r, i) => (
          <div className="coach-item" key={r.name}>
            <b>
              {plan ? plan.minutes[b.order[i]] : r.minutes}
              {ui('분')}
            </b>
            <button onClick={() => begin(r.drill)}>
              {term(r.name)} · {r.drill < 0 ? ui('원곡') : term(drills[r.drill].name)}
            </button>
            {i > 0 && (
              <button
                aria-label={term(r.name) + ' ' + ui('위로')}
                onClick={() => {
                  const order = [...b.order]
                  order.splice(i - 1, 0, ...order.splice(i, 1))
                  c.update({ order })
                }}
              >
                ↑
              </button>
            )}
          </div>
        ))}
      </Box>
      <Box
        title={ui('내 음역과 곡의 키')}
        detail={ui(
          '자유 녹음에서 편안하게 오르내린 뒤 실제로 반복할 수 있는 양 끝음을 확인하세요. 주 사용 음역은 유효한 음높이의 가운데 90%입니다.',
        )}
      >
        <p>
          {ui('내 녹음')}
          {'　'}
          {measured ? label(measured) : ui('측정 대기')}
          {'　'}
          {ui('·　가이드')}
          {'　'}
          {used ? label(used) : ui('없음')}
        </p>
        <div className="tools">
          {measured && (
            <button onClick={() => c.update({ comfort: measured })}>{ui('녹음 범위 가져오기')}</button>
          )}
          <button onClick={() => c.update({ comfort: b.comfort ? undefined : [48, 67] })}>
            {b.comfort ? ui('범위 초기화') : ui('직접 범위 지정')}
          </button>
        </div>
        {b.comfort && (
          <div className="fields">
            {b.comfort.map((n, i) => (
              <Num
                key={i}
                title={(i ? ui('편한 최고음') + ' ' : ui('편한 최저음') + ' ') + noteName(n)}
                value={n}
                min={i ? b.comfort![0] + 1 : 24}
                max={i ? 100 : b.comfort![1] - 1}
                set={(x) => {
                  c.update({ comfort: i ? [b.comfort![0], x] : [x, b.comfort![1]] })
                  void c.tones([x]).catch(s.error)
                }}
              />
            ))}
          </div>
        )}
        {b.comfort && <button onClick={() => s.open('library')}>{ui('내 음역으로 선곡하기')}</button>}
        {rec && (
          <>
            <p>
              {ui('추천')} {rec.key > 0 ? '+' : ''}
              {rec.key}
              {ui('키에서 가이드의')} {rec.percent}
              {ui('%가 범위 안에 있습니다.')}{' '}
              {rec.longest > 0 &&
                ui('가장 오래 벗어나는 곳 ·') +
                  ' ' +
                  seconds(rec.t, true) +
                  ' ' +
                  (cues[currentCue(cues, rec.t)]?.text ?? '') +
                  ' (' +
                  rec.longest.toFixed(1) +
                  ui('초)')}
            </p>
            <div className="tools">
              <button onClick={() => s.change(s.tempo, rec.key - s.baseKey)}>{ui('추천 키 적용')}</button>
              <button onClick={() => s.open('tempo')}>{ui('직접 조절')}</button>
            </div>
          </>
        )}
      </Box>
      <Box
        title={ui('입력 점검')}
        detail={ui('첫 1초는 조용히, 다음은 말소리로 녹음하세요. 반주가 마이크에 섞이는지도 들어 보세요.')}
      >
        {!s.demo && t.length > 0 && (
          <p>
            {ui('첫 1초')} {Math.round(percentile(t.slice(0, 62).map((f) => f.level)))}{' '}
            {ui('dBFS · 최대 피크')} {Math.round(t.reduce((v, f) => Math.max(v, f.peak), -120))} dBFS ·{' '}
            {t.some((f) => f.peak >= -0.5)
              ? ui('입력 과부하 주의')
              : t.every((f) => f.level < p.gate)
                ? ui('입력 감지 기준 미만')
                : ui('입력 감지')}
          </p>
        )}
        <p>
          {ui('기기 출력 추정')}{' '}
          {s.ctx?.outputLatency ? Math.round(s.ctx.outputLatency * 1000) + ' ms' : ui('미확인')}{' '}
          {ui('· 추가 보정')} {p.latency} ms
        </p>
        <div className="tools">
          <button onClick={() => s.open('settings')}>{ui('입력과 지연 조정')}</button>
          <button ref={measurement} onClick={() => c.measure()}>
            {ui('4초 지연 측정')}
          </button>
        </div>
        {s.timingHint && <p>{term(s.timingHint)}</p>}
        {c.calibration?.device === p.device && <DelayTrace s={s} report={c.calibration} />}
        <small>
          {ui(
            '스피커에서 작은 음량으로 세 신호를 보냅니다. 점검 소리는 저장하지 않습니다. 이어폰을 쓸 때는 연결한 채로 메트로놈과 녹음 위치를 직접 비교하세요.',
          )}
        </small>
        <Check
          title={
            c.calibration?.delay != null && c.calibration.delay === p.latency && p.checked
              ? ui('측정한 보정값으로 박자 판정 사용')
              : ui('메트로놈과 녹음 위치를 듣고 지연을 확인했어요')
          }
          value={!!p.checked}
          set={(checked) => s.set({ checked })}
        />
      </Box>
      <Spoken s={s} />
      <Box title={ui('반복되는 어려움')}>
        <Field title={ui('기술과 발생 조건')} value={problem} set={write} />
        <Command
          symbol="add"
          label={ui('관찰 추가')}
          disabled={!problem.trim()}
          onClick={() => {
            c.update({ problems: [{ date: localDay(new Date()), text: problem }, ...b.problems] })
            write('')
          }}
        />
        {b.problems.map((r, i) => (
          <div key={i} className="coach-item">
            <span>
              {calendar(r.date)} · {r.text}
            </span>
            <Command
              onClick={() => c.update({ problems: b.problems.filter((x) => x !== r) })}
              symbol="delete"
              label={ui('삭제')}
            />
          </div>
        ))}
      </Box>
      <Box title={ui('연습실 조작')}>
        <Pick
          title={ui('음이름 표기')}
          items={['조표에 맞춤', ...keyNames]}
          value={b.naming == null ? '조표에 맞춤' : keyNames[b.naming]}
          set={(v) =>
            c.update({ naming: v === '조표에 맞춤' ? undefined : keyNames.findIndex((k) => k === v) })
          }
        />
        <Check
          title={ui('세로 음역 고정')}
          value={!!b.pitchWindow}
          set={(v) => c.update({ pitchWindow: v ? [48, 76] : undefined })}
        />
        {b.pitchWindow && (
          <div className="fields">
            {b.pitchWindow.map((v, i) => (
              <Num
                key={i}
                title={(i ? ui('표시 최고음') + ' ' : ui('표시 최저음') + ' ') + noteName(v)}
                value={v}
                min={i ? b.pitchWindow![0] + 5 : 21}
                max={i ? 108 : b.pitchWindow![1] - 5}
                set={(n) => c.update({ pitchWindow: i ? [b.pitchWindow![0], n] : [n, b.pitchWindow![1]] })}
              />
            ))}
          </div>
        )}
        <Num
          title={ui('진행 그래프 한 화면 (초)')}
          value={b.sweep ?? (innerWidth < 600 ? 4 : 8)}
          min={1}
          max={35}
          set={(sweep) => {
            s.zoom = sweep
            c.update({ sweep })
          }}
        />
        <Check title={ui('큰 글자와 높은 대비')} value={b.big} set={(big) => c.update({ big })} />
        <Check
          title={ui('녹음 전 준비음 사용')}
          value={b.cueSound}
          set={(cueSound) => c.update({ cueSound })}
        />
        <p>{ui('Space 재생·정지　/　R 녹음　/　Esc 연습 중지')}</p>
        <button
          onKeyDown={(e) => {
            if (!['Tab', 'Escape', 'Enter'].includes(e.key)) {
              e.preventDefault()
              c.update({ pedal: e.code })
            }
          }}
          onClick={(e) => e.currentTarget.focus()}
        >
          {ui('페달 키 입력 ·')} {b.pedal || ui('미지정')}
        </button>
        {b.pedal && <button onClick={() => c.update({ pedal: '' })}>{ui('매핑 해제')}</button>}
      </Box>
    </>
  )
}
export function Training({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [pattern, set] = useState<Pattern>({
    ...patternDefault,
    name: term(patternDefault.name),
    bpm: s.prefs.bpm,
  })
  const edit = (v: Partial<Pattern>) => set((current) => ({ ...current, ...v }))
  let notes: ReturnType<typeof sequence> = [],
    warning = ''
  try {
    notes = sequence(pattern)
  } catch (e) {
    warning = (e as Error).message
  }
  const low = Math.min(...notes.map((n) => n.note)),
    high = Math.max(...notes.map((n) => n.note))
  const outside = b.comfort && (low < b.comfort[0] || high > b.comfort[1])
  const open = (p: Pattern) => {
    try {
      c.practice(piano(sequence(p), p.name, s.prefs.a4, 'pattern-' + JSON.stringify(p)), p.bpm)
      s.play()
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <>
      <Repetition s={s} />
      <Box collapsible={false} title={ui('기술별 훈련')}>
        <Pick
          title={ui('연습 목표')}
          items={drills.map((d) => d.name)}
          value={drills[b.focus].name}
          set={(v) => c.update({ focus: drills.findIndex((d) => d.name === v) })}
        />
        <div className="focus-score">
          <DrillScore key={b.focus} index={b.focus} />
        </div>
        <p>{term(coaching[b.focus])}</p>
        <div className="tools">
          <Command
            symbol="play"
            label={ui('합성 예시 듣기')}
            className="primary"
            onClick={() => {
              c.drill(b.focus)
              s.play()
            }}
          />
          <Command
            symbol="settings"
            label={ui('시작 음·속도 설정')}
            onClick={() => {
              s.trainingDrill = b.focus
              s.open('training')
            }}
          />
        </div>
      </Box>
      <Demonstrations s={s} />
      <Synthesis s={s} />
      <Ear s={s} />
      <Memory s={s} />
      <Sight s={s} />
      <GroovePanel s={s} />
      <Meter s={s} />
      <Tanpura s={s} />
      <Duo s={s} />
      <Box
        title={ui('건반으로 음형 만들기')}
        detail={ui(
          '건반을 누르면 음이 추가됩니다. 시작 음 기준 반음 수, 콜론 뒤 박수, 쉼표(-), 강세(!)를 사용하세요.',
        )}
      >
        <div className="tools">
          {[
            patternDefault,
            {
              ...patternDefault,
              name: '블루스 리프',
              score: '!0:0.5 3:0.5 5:0.5 6:0.25 7:0.25 10:0.5 7:0.5 5:0.5 3:0.5 0:2',
              vowel: 'や いぇ え',
            },
            {
              ...patternDefault,
              name: '팝 앞꾸밈',
              score: '-:0.5 2:0.25 4:0.25 !7:1.5 4:0.5 2 0:2',
              vowel: 'あ',
            },
            {
              ...patternDefault,
              name: '펜타토닉 런',
              score: '12:0.5 9:0.25 7:0.25 4:0.5 2:0.25 4:0.25 !0:2',
              vowel: 'う',
            },
            { ...patternDefault, name: '옥타브 도착', score: '0 4 7 !12:2 7 4 0:2', vowel: 'に ね な' },
            {
              ...patternDefault,
              name: '허밍에서 모음으로',
              score: '0:2 2:2 4:2 2:2 0:2',
              vowel: 'ん あ ん あ ん',
            },
            { ...patternDefault, name: '엇박과 쉼', score: '!0:0.5 -:0.5 0:0.5 !0:0.5 - 0:1' },
            { ...patternDefault, name: '모음 바꾸기', vowel: 'あ い う', score: '0:2 0:2 0:2' },
          ].map((p) => (
            <button key={p.name} onClick={() => set({ ...p, name: term(p.name) })}>
              {term(p.name)}
            </button>
          ))}
        </div>
        <Field title={ui('음형 이름')} value={pattern.name} set={(name) => edit({ name })} />
        <Keyboard s={s} pattern={pattern} edit={edit} />
        <Field title={ui('음형')} value={pattern.score} set={(score) => edit({ score })} />
        <div className="tools">
          <button onClick={() => edit({ score: '' })}>{ui('비우기')}</button>
          <button onClick={() => edit({ score: pattern.score + ' -' })}>{ui('쉼표 추가')}</button>
        </div>
        <div className="fields">
          <Num
            title={
              ui('시작 음') +
              ' ' +
              noteName(pattern.root) +
              ' · ' +
              freq(pattern.root, s.prefs.a4).toFixed(1) +
              ' Hz'
            }
            min={21}
            max={108}
            value={pattern.root}
            set={(root) => edit({ root })}
          />
          <Num
            title={ui('빠르기 (BPM)')}
            min={40}
            max={220}
            value={pattern.bpm}
            set={(bpm) => edit({ bpm })}
          />
          <Num
            title={ui('반복 횟수')}
            min={1}
            max={12}
            value={pattern.rounds}
            set={(rounds) =>
              edit({ rounds, turn: pattern.turn && rounds > pattern.turn ? pattern.turn : undefined })
            }
          />
          <Num
            title={ui('회당 이동 (반음)')}
            min={-12}
            max={12}
            value={pattern.shift}
            set={(shift) => edit({ shift })}
          />
        </div>
        <Num
          title={ui('조 이동 사이 휴식 (초)')}
          min={0}
          max={60}
          value={pattern.rest ?? 2}
          set={(rest) => edit({ rest })}
        />
        <Check
          title={ui('지정한 조에서 방향 전환')}
          value={!!pattern.turn}
          set={(v) =>
            edit({ turn: v ? 3 : undefined, rounds: v ? Math.max(5, pattern.rounds) : pattern.rounds })
          }
        />
        {!!pattern.turn && (
          <Num
            title={ui('방향을 바꿀 회차')}
            value={pattern.turn}
            min={2}
            max={11}
            set={(turn) => edit({ turn, rounds: Math.max(turn + 1, pattern.rounds) })}
          />
        )}
        {pattern.rounds > 1 && (
          <p>
            {ui('시작 음')}{' '}
            {Array.from({ length: pattern.rounds }, (_, i) => noteName(rootAt(pattern, i))).join(' → ')}
          </p>
        )}
        {!!pattern.shift && (
          <Num
            title={ui('마지막 조의 시작 음') + ' ' + noteName(rootAt(pattern, pattern.rounds - 1))}
            min={21}
            max={108}
            value={clamp(rootAt(pattern, pattern.rounds - 1), 21, 108)}
            set={(note) => {
              const rounds = Array.from({ length: 12 }, (_, i) => i + 1).find(
                (n) => (!pattern.turn || n > pattern.turn) && rootAt(pattern, n - 1) === note,
              )
              if (rounds) edit({ rounds })
              else s.notify('이동 폭과 전환을 유지하면서 12회 안에 도달할 수 있는 음을 선택하세요.')
            }}
          />
        )}
        <Field title={ui('모음 또는 가사')} value={pattern.vowel} set={(vowel) => edit({ vowel })} />
        <p>
          {term(warning) || label([low, high])}
          {outside && ' ' + ui('· 편한 음역을 벗어납니다.')}
        </p>
        <div className="tools">
          {outside && (
            <button onClick={() => edit({ root: clamp(pattern.root + b.comfort![1] - high, 21, 108) })}>
              {ui('최고음 맞추기')}
            </button>
          )}
          <button disabled={!!warning} onClick={() => open(pattern)}>
            {ui('건반 연습 열기')}
          </button>
          <button
            disabled={!!warning || !!outside}
            onClick={() => {
              try {
                c.startPattern(pattern, pattern.rest ?? 2)
              } catch (e) {
                s.error(e)
              }
            }}
          >
            {ui('한 조씩 시범과 응답 녹음')}
          </button>
          <Command
            symbol="save"
            label={ui('교재에 저장')}
            disabled={!!warning}
            onClick={() => c.update({ patterns: [pattern, ...b.patterns] })}
          />
        </div>
        {b.patterns.map((p, i) => (
          <div className="coach-item" key={i}>
            <button onClick={() => set(p)}>
              {p.name} {ui('편집')}
            </button>
            <Command onClick={() => open(p)} symbol="open" label={ui('열기')} />
            <Command
              onClick={() => c.update({ patterns: b.patterns.filter((x) => x !== p) })}
              symbol="delete"
              label={ui('삭제')}
            />
          </div>
        ))}
      </Box>
      <ScoreFiles s={s} />
    </>
  )
}
