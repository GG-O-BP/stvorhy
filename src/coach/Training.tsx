import { Synthesis, Spoken } from './Acoustics.tsx'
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
import { Memory } from './Memory.tsx'
import { patternDefault, piano, sequence, rootAt } from './piano.ts'
import { recommend, tessitura, percentile } from './analysis.ts'
import { Repetition } from './SongPractice.tsx'
import { Box, Field, Num, Pick, Check, type Props } from './fields.tsx'
import { single } from './session.ts'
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
      measurement.current?.focus({ preventScroll: true })
      measurement.current?.closest('section')?.scrollIntoView({ block: 'center' })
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
  const latest = c.records.find((r) => r.id === b.pinned) ?? c.records[0],
    task = b.tasks.find((t) => !t.submission)
  const selected = b.teacher ? b.tasks.find((t) => t.submission && !t.reply) : task
  const visit = () =>
    selected?.submission
      ? s.recall(c.records.find((r) => r.id === selected.submission)!)
      : selected && c.openTask(selected).catch(s.error)
  return (
    <>
      <div className="coach-hero">
        <small>
          {c.profile}　/　{b.teacher ? '강사 보기' : '개인 연습'}
        </small>
        <h3>{selected?.goal || b.target || '오늘은 어디를 다시 부를까요?'}</h3>
        <div className="tools">
          {selected && (
            <button className="primary" onClick={visit}>
              {b.teacher ? '제출본 확인' : '과제 이어 하기'}
            </button>
          )}
          {latest && <button onClick={() => s.recall(latest, false, true)}>지난 녹음 열기</button>}
          <button
            onClick={() => {
              s.reset({ kind: '자유 연습', name: '자유 연습', duration: 0 })
              s.goal = b.target
              s.play('record')
            }}
          >
            자유 녹음
          </button>
          <button onClick={() => s.open('profiles')}>수강생 변경</button>
        </div>
      </div>
      <Journal s={s} />
      <Course s={s} />
      <Study s={s} />
      <Box title="오늘의 목표">
        <Field title="한 가지 바꿔 볼 소리" value={b.target} set={(target) => c.update({ target })} />
        <div className="fields">
          <Pick
            title="현재 수준"
            items={['입문', '기초', '중급', '고급', '전문']}
            value={b.level}
            set={(level) => c.update({ level })}
          />
          <Num
            title="연습 시간 (분)"
            min={3}
            max={120}
            value={b.minutes}
            set={(minutes) => c.update({ minutes })}
          />
        </div>
        <Pick
          title="집중할 기술"
          items={drills.map((d) => d.name)}
          value={drills[b.focus].name}
          set={(name) => c.update({ focus: drills.findIndex((d) => d.name === name) })}
        />
        <Check
          title="같은 조건의 녹음으로 다음 훈련 조절"
          value={!!plan}
          set={(adaptive) => c.update({ adaptive })}
        />
        {plan && (
          <div className="plan-note">
            <b>
              {noteName(plan.root)} · {plan.bpm} BPM · {plan.rounds}회
            </b>
            <p>
              {plan.message} {plan.shorten && '편한 음역에 들어가는 음만 연주합니다.'}
            </p>
          </div>
        )}
        {routine(b).map((r, i) => (
          <div className="coach-item" key={r.name}>
            <b>{plan ? plan.minutes[b.order[i]] : r.minutes}분</b>
            <button onClick={() => begin(r.drill)}>
              {r.name} · {r.drill < 0 ? '원곡' : drills[r.drill].name}
            </button>
            {i > 0 && (
              <button
                aria-label={r.name + ' 위로'}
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
        title="내 음역과 곡의 키"
        detail="자유 녹음에서 편안하게 오르내린 뒤 실제로 반복할 수 있는 양 끝음을 확인하세요. 주 사용 음역은 유효한 음높이의 가운데 90%입니다."
      >
        <p>
          내 녹음　{measured ? label(measured) : '측정 대기'}　·　가이드　{used ? label(used) : '없음'}
        </p>
        <div className="tools">
          {measured && <button onClick={() => c.update({ comfort: measured })}>녹음 범위 가져오기</button>}
          <button onClick={() => c.update({ comfort: b.comfort ? undefined : [48, 67] })}>
            {b.comfort ? '범위 초기화' : '직접 범위 지정'}
          </button>
        </div>
        {b.comfort && (
          <div className="fields">
            {b.comfort.map((n, i) => (
              <Num
                key={i}
                title={(i ? '편한 최고음 ' : '편한 최저음 ') + noteName(n)}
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
        {b.comfort && <button onClick={() => s.open('library')}>내 음역으로 선곡하기</button>}
        {rec && (
          <>
            <p>
              추천 {rec.key > 0 ? '+' : ''}
              {rec.key}키에서 가이드의 {rec.percent}%가 범위 안에 있습니다.{' '}
              {rec.longest > 0 &&
                '가장 오래 벗어나는 곳 · ' +
                  seconds(rec.t, true) +
                  ' ' +
                  (cues[currentCue(cues, rec.t)]?.text ?? '') +
                  ' (' +
                  rec.longest.toFixed(1) +
                  '초)'}
            </p>
            <div className="tools">
              <button onClick={() => s.change(s.tempo, rec.key - s.baseKey)}>추천 키 적용</button>
              <button onClick={() => s.open('tempo')}>직접 조절</button>
            </div>
          </>
        )}
      </Box>
      <Box
        title="입력 점검"
        detail="첫 1초는 조용히, 다음은 말소리로 녹음하세요. 반주가 마이크에 섞이는지도 들어 보세요."
      >
        {!s.demo && t.length > 0 && (
          <p>
            첫 1초 {Math.round(percentile(t.slice(0, 62).map((f) => f.level)))} dBFS · 최대 피크{' '}
            {Math.round(t.reduce((v, f) => Math.max(v, f.peak), -120))} dBFS ·{' '}
            {t.some((f) => f.peak >= -0.5)
              ? '입력 과부하 주의'
              : t.every((f) => f.level < p.gate)
                ? '입력 감지 기준 미만'
                : '입력 감지'}
          </p>
        )}
        <p>
          기기 출력 추정 {s.ctx?.outputLatency ? Math.round(s.ctx.outputLatency * 1000) + ' ms' : '미확인'} ·
          추가 보정 {p.latency} ms
        </p>
        <div className="tools">
          <button onClick={() => s.open('settings')}>입력과 지연 조정</button>
          <button ref={measurement} onClick={() => c.measure()}>
            4초 지연 측정
          </button>
        </div>
        {s.timingHint && <p>{s.timingHint}</p>}
        {c.calibration?.device === p.device && <DelayTrace s={s} report={c.calibration} />}
        <small>
          스피커에서 작은 음량으로 세 신호를 보냅니다. 점검 소리는 저장하지 않습니다. 이어폰을 쓸 때는 연결한
          채로 메트로놈과 녹음 위치를 직접 비교하세요.
        </small>
        <Check
          title={
            c.calibration?.delay != null && c.calibration.delay === p.latency && p.checked
              ? '측정한 보정값으로 박자 판정 사용'
              : '메트로놈과 녹음 위치를 듣고 지연을 확인했어요'
          }
          value={!!p.checked}
          set={(checked) => s.set({ checked })}
        />
      </Box>
      <Spoken s={s} />
      <Box title="반복되는 어려움">
        <Field title="기술과 발생 조건" value={problem} set={write} />
        <button
          disabled={!problem.trim()}
          onClick={() => {
            c.update({ problems: [{ date: new Date().toLocaleDateString(), text: problem }, ...b.problems] })
            write('')
          }}
        >
          관찰 추가
        </button>
        {b.problems.map((r, i) => (
          <div key={i} className="coach-item">
            <span>
              {r.date} · {r.text}
            </span>
            <button onClick={() => c.update({ problems: b.problems.filter((x) => x !== r) })}>삭제</button>
          </div>
        ))}
      </Box>
      <Box title="연습실 조작">
        <Pick
          title="음이름 표기"
          items={['조표에 맞춤', ...keyNames]}
          value={b.naming == null ? '조표에 맞춤' : keyNames[b.naming]}
          set={(v) =>
            c.update({ naming: v === '조표에 맞춤' ? undefined : keyNames.findIndex((k) => k === v) })
          }
        />
        <Check
          title="세로 음역 고정"
          value={!!b.pitchWindow}
          set={(v) => c.update({ pitchWindow: v ? [48, 76] : undefined })}
        />
        {b.pitchWindow && (
          <div className="fields">
            {b.pitchWindow.map((v, i) => (
              <Num
                key={i}
                title={(i ? '표시 최고음 ' : '표시 최저음 ') + noteName(v)}
                value={v}
                min={i ? b.pitchWindow![0] + 5 : 21}
                max={i ? 108 : b.pitchWindow![1] - 5}
                set={(n) => c.update({ pitchWindow: i ? [b.pitchWindow![0], n] : [n, b.pitchWindow![1]] })}
              />
            ))}
          </div>
        )}
        <Num
          title="진행 그래프 한 화면 (초)"
          value={b.sweep ?? (innerWidth < 600 ? 4 : 8)}
          min={1}
          max={35}
          set={(sweep) => {
            s.zoom = sweep
            c.update({ sweep })
          }}
        />
        <Check title="큰 글자와 높은 대비" value={b.big} set={(big) => c.update({ big })} />
        <Check title="녹음 전 준비음 사용" value={b.cueSound} set={(cueSound) => c.update({ cueSound })} />
        <p>Space 재생·정지　/　R 녹음　/　Esc 연습 중지</p>
        <button
          onKeyDown={(e) => {
            if (!['Tab', 'Escape', 'Enter'].includes(e.key)) {
              e.preventDefault()
              c.update({ pedal: e.code })
            }
          }}
          onClick={(e) => e.currentTarget.focus()}
        >
          페달 키 입력 · {b.pedal || '미지정'}
        </button>
        {b.pedal && <button onClick={() => c.update({ pedal: '' })}>매핑 해제</button>}
      </Box>
    </>
  )
}
function Ear({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [pair, choose] = useState<number[]>([]),
    [msg, result] = useState('')
  const [blind, hide] = useState(false)
  const [type, set] = useState('높낮이')
  const interval = type === '간격' || type === '화성 간격'
  const play = (ns: number[]) => void c.tones(ns, type === '화성 간격').catch(s.error)
  const ask = () => {
    const a = 55 + Math.floor(Math.random() * 9),
      delta = interval ? Math.floor(Math.random() * 25) - 12 : Math.floor(Math.random() * 5) - 2
    const ns =
      type === '선율 기억' ? [a, a + delta, a + 4, a + 2] : type === '단음 모사' ? [a] : [a, a + delta]
    choose(ns)
    result('')
    play(ns)
  }
  return (
    <Box
      title="청음과 따라 부르기"
      detail={'듣기 정답 ' + b.ear.correct + ' / ' + b.ear.done + ' · 발성 기록과 따로 저장합니다.'}
    >
      <Pick
        title="문제"
        items={['높낮이', '간격', '화성 간격', '단음 모사', '선율 기억']}
        value={type}
        set={(v) => {
          set(v)
          choose([])
          result('')
        }}
      />
      <div className="tools">
        <button onClick={ask}>새 문제 듣기</button>
        {!!pair.length && <button onClick={() => play(pair)}>다시 듣기</button>}
      </div>
      {pair.length === 2 && !msg && (
        <div className="tools">
          {(interval ? Array.from({ length: 13 }, (_, n) => n + '반음') : ['낮다', '같다', '높다']).map(
            (v, i, opts) => (
              <button
                key={v}
                onClick={() => {
                  const d = pair[1] - pair[0],
                    a = interval ? Math.abs(d) : Math.sign(d) + 1
                  c.update({ ear: { done: b.ear.done + 1, correct: b.ear.correct + Number(a === i) } })
                  result((i === a ? '정답 · ' : '정답은 ') + opts[a] + '　' + label(pair))
                }}
              >
                {v}
              </button>
            ),
          )}
        </div>
      )}
      <p role="status">{msg}</p>
      {!!pair.length && <Check title="음정 화면을 가리고 기억해서 부르기" value={blind} set={hide} />}

      {!!pair.length && (
        <button
          onClick={() => {
            c.practice(
              piano(
                pair.map((note, i) => ({ note, start: i * 0.6 + 0.24, end: i * 0.6 + 0.8 })),
                '청음 · ' + type,
                s.prefs.a4,
              ),
              100,
            )
            c.start({ ...single, echo: true, replay: !blind, stage: blind ? '화면 숨김' : undefined })
          }}
        >
          듣고 무반주로 재현
        </button>
      )}
    </Box>
  )
}
export function Training({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [pattern, set] = useState<Pattern>({ ...patternDefault, bpm: s.prefs.bpm })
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
      <Box title="기술별 훈련">
        <Pick
          title="연습 목표"
          items={drills.map((d) => d.name)}
          value={drills[b.focus].name}
          set={(v) => c.update({ focus: drills.findIndex((d) => d.name === v) })}
        />
        <p>
          {drills[b.focus].guide} {coaching[b.focus]}
        </p>
        <div className="tools">
          <button
            className="primary"
            onClick={() => {
              c.drill(b.focus)
              s.play()
            }}
          >
            합성 예시 듣기
          </button>
          <button onClick={() => s.open('training')}>시작 음·속도 설정</button>
        </div>
        <p>강사 시범은 음형을 연 뒤 위에서 녹음하세요. 복습 후 곡으로 돌아가 같은 소리를 가사에 붙이세요.</p>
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
        title="건반으로 음형 만들기"
        detail="건반을 누르면 음이 추가됩니다. 시작 음 기준 반음 수, 콜론 뒤 박수, 쉼표(-), 강세(!)를 사용하세요."
      >
        <div className="tools">
          {[
            patternDefault,
            {
              ...patternDefault,
              name: '블루스 리프',
              score: '!0:0.5 3:0.5 5:0.5 6:0.25 7:0.25 10:0.5 7:0.5 5:0.5 3:0.5 0:2',
              vowel: '야 예 에',
            },
            {
              ...patternDefault,
              name: '팝 앞꾸밈',
              score: '-:0.5 2:0.25 4:0.25 !7:1.5 4:0.5 2 0:2',
              vowel: '아',
            },
            {
              ...patternDefault,
              name: '펜타토닉 런',
              score: '12:0.5 9:0.25 7:0.25 4:0.5 2:0.25 4:0.25 !0:2',
              vowel: '우',
            },
            { ...patternDefault, name: '옥타브 도착', score: '0 4 7 !12:2 7 4 0:2', vowel: '니 네 나' },
            {
              ...patternDefault,
              name: '허밍에서 모음으로',
              score: '0:2 2:2 4:2 2:2 0:2',
              vowel: '음 아 음 아 음',
            },
            { ...patternDefault, name: '엇박과 쉼', score: '!0:0.5 -:0.5 0:0.5 !0:0.5 - 0:1' },
            { ...patternDefault, name: '모음 바꾸기', vowel: '아 이 우', score: '0:2 0:2 0:2' },
          ].map((p) => (
            <button key={p.name} onClick={() => set(p)}>
              {p.name}
            </button>
          ))}
        </div>
        <Field title="음형 이름" value={pattern.name} set={(name) => edit({ name })} />
        <Keyboard s={s} pattern={pattern} edit={edit} />
        <Field title="음형" value={pattern.score} set={(score) => edit({ score })} />
        <div className="tools">
          <button onClick={() => edit({ score: '' })}>비우기</button>
          <button onClick={() => edit({ score: pattern.score + ' -' })}>쉼표 추가</button>
        </div>
        <div className="fields">
          <Num
            title={
              '시작 음 ' + noteName(pattern.root) + ' · ' + freq(pattern.root, s.prefs.a4).toFixed(1) + ' Hz'
            }
            min={21}
            max={108}
            value={pattern.root}
            set={(root) => edit({ root })}
          />
          <Num title="빠르기 (BPM)" min={40} max={220} value={pattern.bpm} set={(bpm) => edit({ bpm })} />
          <Num
            title="반복 횟수"
            min={1}
            max={12}
            value={pattern.rounds}
            set={(rounds) =>
              edit({ rounds, turn: pattern.turn && rounds > pattern.turn ? pattern.turn : undefined })
            }
          />
          <Num
            title="회당 이동 (반음)"
            min={-12}
            max={12}
            value={pattern.shift}
            set={(shift) => edit({ shift })}
          />
        </div>
        <Num
          title="조 이동 사이 휴식 (초)"
          min={0}
          max={60}
          value={pattern.rest ?? 2}
          set={(rest) => edit({ rest })}
        />
        <Check
          title="지정한 조에서 방향 전환"
          value={!!pattern.turn}
          set={(v) =>
            edit({ turn: v ? 3 : undefined, rounds: v ? Math.max(5, pattern.rounds) : pattern.rounds })
          }
        />
        {!!pattern.turn && (
          <Num
            title="방향을 바꿀 회차"
            value={pattern.turn}
            min={2}
            max={11}
            set={(turn) => edit({ turn, rounds: Math.max(turn + 1, pattern.rounds) })}
          />
        )}
        {pattern.rounds > 1 && (
          <p>
            시작 음　
            {Array.from({ length: pattern.rounds }, (_, i) => noteName(rootAt(pattern, i))).join(' → ')}
          </p>
        )}
        {!!pattern.shift && (
          <Num
            title={'마지막 조의 시작 음 ' + noteName(rootAt(pattern, pattern.rounds - 1))}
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
        <Field title="모음 또는 가사" value={pattern.vowel} set={(vowel) => edit({ vowel })} />
        <p>
          {warning || label([low, high])}
          {outside && ' · 편한 음역을 벗어납니다.'}
        </p>
        <div className="tools">
          {outside && (
            <button onClick={() => edit({ root: clamp(pattern.root + b.comfort![1] - high, 21, 108) })}>
              최고음 맞추기
            </button>
          )}
          <button disabled={!!warning} onClick={() => open(pattern)}>
            건반 연습 열기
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
            한 조씩 시범과 응답 녹음
          </button>
          <button disabled={!!warning} onClick={() => c.update({ patterns: [pattern, ...b.patterns] })}>
            교재에 저장
          </button>
        </div>
        {b.patterns.map((p, i) => (
          <div className="coach-item" key={i}>
            <button onClick={() => set(p)}>{p.name} 편집</button>
            <button onClick={() => open(p)}>열기</button>
            <button onClick={() => c.update({ patterns: b.patterns.filter((x) => x !== p) })}>삭제</button>
          </div>
        ))}
      </Box>
      <ScoreFiles s={s} />
    </>
  )
}
