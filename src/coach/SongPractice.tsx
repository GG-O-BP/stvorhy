import { FollowSetup } from './FollowPanel.tsx'
import { ArtSongs } from './ArtSongs.tsx'
import { Diction } from './Diction.tsx'
import { Structure } from './Structure.tsx'
import { Breakdown } from './Chain.tsx'
import { Ensemble } from './Ensemble.tsx'
import { useMemo, useState } from 'react'
import { seconds, type Cue, type Segment } from '../audio/core.ts'
import { currentCue, guideNotes } from '../phrase.ts'
import { Box, Num, Pick, Field, Check, type Props } from './fields.tsx'
import { isModel, genres } from './book.ts'
import { rehearsal, sessionLength, stepCount } from './repetition.ts'
import './repetition.css'
import { single } from './session.ts'
import { piano } from './piano.ts'
import { ScoreFiles } from './notation.tsx'
export const stamp = (r: Segment) => r.map((n) => seconds(n, true)).join(' – ')
export function Repetition({ s }: Props) {
  const c = s.coach,
    b = c.book,
    task = b.tasks.find((t) => t.id === c.taskId)
  const [opts, set] = useState({ ...single, rounds: task?.repeats ?? 3 })
  const plan = rehearsal(opts, s.tempo, s.key, s.mix.guide)
  const steps = stepCount(opts.rounds, opts.stepRepeats)
  const change =
    opts.targetTempo != null && steps > 1 ? (opts.targetTempo - s.tempo) / (steps - 1) : opts.increase
  const [startAt, finish] = s.activeLoop && s.loop ? s.loop : [0, s.duration]
  const timing = sessionLength(
    plan.rows,
    startAt,
    finish - startAt,
    s.tempo,
    opts.rest,
    s.song.backing ? (opts.preRoll ?? 0) : 0,
    s.prefs.count || (b.cueSound ? 2 : 0),
    s.prefs.bpm,
    opts.replay,
  )
  const moving = plan.rows.some((r) => r.key !== s.key || r.tempo !== s.tempo)
  const models = c.overlapping(c.range).filter(isModel)
  const [id, choose] = useState(task?.demo ?? models[0]?.id ?? '')
  const demo = models.find((r) => r.id === id)
  const start = async (echo: boolean) => {
    if (plan.issue) return s.notify(plan.issue)
    const model = echo && demo ? await c.reference(demo) : undefined
    if (model && !s.activeLoop) {
      s.setLoop([model.start, Math.min(s.duration, model.start + model.samples.length / 44100)])
    }
    c.start({
      ...opts,
      increase: change,
      echo,
      model,
      role: b.part === '주선율' ? '수강생' : (b.part as '화음' | '더블링'),
    })
  }
  return (
    <Box
      title="듣고 따라 부르기"
      detail={
        s.song.name +
        '　·　' +
        (s.activeLoop && s.loop ? stamp(s.loop) : '처음부터') +
        (s.demo ? '　·　합성 예시' : '')
      }
    >
      <div className="tools">
        {(['강사 시범', '낭독'] as const).map((role) => (
          <button key={role} onClick={() => c.start({ ...single, role })}>
            {role} 녹음
          </button>
        ))}
      </div>
      {s.free ? (
        <p>
          자유 녹음을 마치고 레슨 기록을 열어 구간을 정하세요. 교대 훈련에는 가이드 또는 반주가 필요합니다.
        </p>
      ) : (
        <>
          <label>
            먼저 들을 소리
            <select value={id} onChange={(e) => choose(e.target.value)}>
              <option value="">곡 가이드</option>
              {models.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.role} · {new Date(r.created).toLocaleString()} · {r.seconds.toFixed(1)}초
                </option>
              ))}
            </select>
          </label>
          <div className="fields">
            <Num
              title="녹음 횟수"
              min={1}
              max={12}
              value={opts.rounds}
              set={(rounds) =>
                set({
                  ...opts,
                  rounds,
                  stepRepeats: Math.min(Math.max(1, rounds - 1), opts.stepRepeats ?? 1),
                })
              }
            />
            <Num
              title="사이 휴식 (초)"
              min={0}
              max={60}
              value={opts.rest}
              set={(rest) => set({ ...opts, rest })}
            />
            {opts.rounds > 1 && (
              <Num
                title="한 단계에 부를 횟수"
                min={1}
                max={Math.max(1, opts.rounds - 1)}
                value={opts.stepRepeats ?? 1}
                set={(stepRepeats) => set({ ...opts, stepRepeats })}
              />
            )}
            <Num
              title={(opts.stepRepeats ?? 1) > 1 ? '단계별 속도 변화 (%)' : '회당 속도 변화 (%)'}
              min={-100}
              max={100}
              value={Number((change * 100).toFixed(2))}
              step={0.01}
              set={(n) => set({ ...opts, increase: n / 100, targetTempo: undefined })}
            />
            {opts.rounds > 1 && (
              <Num
                title="마지막 회 속도 (%)"
                min={50}
                max={150}
                value={Math.min(
                  150,
                  Math.max(50, Math.round(100 * (opts.targetTempo ?? s.tempo + opts.increase * (steps - 1)))),
                )}
                set={(v) =>
                  set({ ...opts, targetTempo: v / 100, increase: (v / 100 - s.tempo) / (steps - 1) })
                }
              />
            )}
            <Num title="준비 박" min={0} max={8} value={s.prefs.count} set={(count) => s.set({ count })} />
          </div>
          {s.song.backing && s.activeLoop && !!s.loop?.[0] && (
            <Num
              title="녹음 전 반주 (박)"
              min={0}
              max={32}
              value={opts.preRoll ?? 0}
              set={(preRoll) => set({ ...opts, preRoll })}
            />
          )}
          <Num
            title={(opts.stepRepeats ?? 1) > 1 ? '단계별 키 변화 (반음)' : '회당 키 변화 (반음)'}
            min={-12}
            max={12}
            value={opts.moveKey ?? 0}
            set={(moveKey) => set({ ...opts, moveKey })}
          />
          <Check
            title="연속 녹음에서 가이드를 마지막 회까지 줄이기"
            value={opts.fade}
            set={(fade) => set({ ...opts, fade })}
          />
          <Check
            title="교대 시범을 첫 음으로 줄이기 · 여러 회면 두 번째부터"
            value={!!opts.firstNote}
            set={(firstNote) => set({ ...opts, firstNote })}
          />
          <Check
            title="각 녹음을 마친 뒤 내 소리 듣기"
            value={opts.replay}
            set={(replay) => set({ ...opts, replay })}
          />
          <div className="round-plan">
            <div>
              <b>연속 녹음 순서</b>
              {!plan.issue && (
                <span>
                  약 {Math.ceil(timing.total)}초 · 노래 {Math.round(timing.singing * 10) / 10}초
                </span>
              )}
            </div>
            <table aria-label="연속 녹음 회차별 조건">
              <thead>
                <tr>
                  <th scope="col">회차</th>
                  <th scope="col">속도</th>
                  <th scope="col">키</th>
                  <th scope="col">가이드</th>
                </tr>
              </thead>
              <tbody>
                {plan.rows.map((r, i) => (
                  <tr key={r.number} data-step={r.step !== plan.rows[i - 1]?.step}>
                    <th scope="row">{r.number}</th>
                    <td>{Math.round(r.tempo * 100)}%</td>
                    <td>
                      {r.key > 0 ? '+' : ''}
                      {r.key}
                    </td>
                    <td>
                      <i aria-hidden style={{ width: Math.min(r.guide, 1) * 100 + '%' }} />
                      {r.guide ? Math.round(100 * r.guide) + '%' : '끔'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.issue ? (
              <div role="alert">
                <b>{plan.issue}</b>
                {plan.rows.length > 0 && (
                  <button
                    onClick={() =>
                      set({
                        ...opts,
                        rounds: plan.rows.length,
                        stepRepeats: Math.min(opts.stepRepeats ?? 1, Math.max(1, plan.rows.length - 1)),
                        targetTempo: undefined,
                        increase: change,
                      })
                    }
                  >
                    {plan.rows.length}회까지만 부르기
                  </button>
                )}
              </div>
            ) : (
              <small>
                준비와 휴식{opts.replay ? ', 다시 듣기' : ''}을 합친 시간입니다. 파일 처리 시간은 제외합니다.
              </small>
            )}
            <small>
              시범과 교대하면 먼저 듣고 가이드 없이 부릅니다. 준비 박이 0이면 교대할 때 2박을 셉니다.
            </small>
          </div>
          <div className="tools">
            <button
              className="primary"
              disabled={!!plan.issue || (!demo && !s.song.guide) || (!!demo && moving)}
              onClick={() => void start(true).catch(s.error)}
            >
              시범 → 내 차례
            </button>
            <button disabled={!!plan.issue} onClick={() => void start(false).catch(s.error)}>
              연속 녹음 시작
            </button>
          </div>
          {demo && moving && (
            <p>
              강사 시범은 녹음한 키와 속도에서만 교대할 수 있습니다. 먼저 들을 소리를 곡 가이드로 바꾸거나
              키와 속도 변화를 0으로 두세요.
            </p>
          )}
        </>
      )}
    </Box>
  )
}
function Sections({ s }: Props) {
  const c = s.coach,
    b = c.book
  const [label, set] = useState('후렴'),
    [range, move] = useState<Segment>(c.range)
  const [lead, before] = useState(0),
    [tail, after] = useState(0)
  const [part, select] = useState('후렴')
  const entry = { ...c.setting, range, label: label.trim(), lead, tail }
  const sections = b.sections.filter((x) => x.source === s.song.uid)
  const marks = b.holds.filter((x) => x.source === s.song.uid)
  const invalid = !entry.label || range[1] - range[0] < 0.2
  return (
    <Box title="구간 지도" detail="시간은 초 단위입니다. 키, 속도, 믹스와 준비 박도 함께 저장합니다.">
      <div className="tools">
        {['인트로', '벌스', '프리코러스', '후렴', '브리지', '아웃트로'].map((p) => (
          <button
            key={p}
            aria-pressed={part === p}
            onClick={() => {
              select(p)
              set(p)
            }}
          >
            {p}
          </button>
        ))}
      </div>
      <Field title="구간 이름" value={label} set={set} />
      <div className="fields">
        <Num
          title="시작"
          min={0}
          max={s.duration}
          value={range[0]}
          step={0.01}
          set={(n) => move([n, range[1]])}
        />
        <Num
          title="끝"
          min={0}
          max={s.duration}
          value={range[1]}
          step={0.01}
          set={(n) => move([range[0], n])}
        />
        <Num title="앞 여유" min={0} max={60} value={lead} set={before} step={0.1} />
        <Num title="끝 여유" min={0} max={60} value={tail} set={after} step={0.1} />
      </div>
      <div className="tools">
        <button
          disabled={invalid}
          onClick={() => c.update({ sections: [...b.sections, { ...entry, id: crypto.randomUUID() }] })}
        >
          구간 저장
        </button>
        <button disabled={invalid} onClick={() => c.loadSetting(entry, lead, tail)}>
          이 구간 연습
        </button>
        <button onClick={() => s.setLoop()}>반복 해제</button>
        <button
          disabled={!s.song.guide && !s.song.backing}
          onClick={() => {
            s.open(null)
            s.conduct()
          }}
        >
          반주 지휘
        </button>
      </div>
      {c.direction && c.direction.source === s.song.uid && (
        <div className="tools">
          <button
            disabled={!label.trim()}
            onClick={() => {
              const v = c.direction!
              if (c.update({ sections: [...b.sections, { ...v, label: label.trim() + ' · 지휘' }] }))
                c.direction = undefined
            }}
          >
            방금 지휘 저장 · {c.direction.commands!.length}개 변화
          </button>
          <small>
            이름, 시작·끝, 속도 변화, 가이드 크기와 늘임표를 보관합니다. 중간에 멈춘 뒤에는 마지막 속도로
            이어집니다.
          </small>
        </div>
      )}
      <details>
        <summary>늘임표와 대기 신호 · {marks.length}</summary>
        <p>일반 재생 중에 이 시각에서 멈춥니다. 다시 재생하면 이어집니다. 녹음과 실전은 계속 진행합니다.</p>
        <button
          disabled={range[1] >= s.duration - 0.02}
          onClick={() => c.update({ holds: [...b.holds, { source: s.song.uid!, t: range[1] * c.tempo }] })}
        >
          구간 끝에 대기 신호 추가
        </button>
        {marks.map((mark, i) => (
          <button key={i} onClick={() => c.update({ holds: b.holds.filter((y) => y !== mark) })}>
            {seconds(mark.t / c.tempo, true)} 신호 삭제
          </button>
        ))}
      </details>
      {sections
        .sort((a, b) => a.range[0] * a.tempo - b.range[0] * b.tempo)
        .map((x) => (
          <div className="coach-item" key={x.id}>
            <button onClick={() => c.loadSetting(x, x.lead, x.tail)}>
              {x.label} · {stamp(x.range)} · {x.key}키 {x.tempo.toFixed(2)}×
            </button>
            {x.commands && (
              <button
                onClick={async () => {
                  await c.loadSetting(x)
                  if (c.key === x.key && Math.abs(c.tempo - x.tempo) < 0.001 && s.song.uid === x.source) {
                    s.open(null)
                    s.conduct(1, x.commands)
                  }
                }}
              >
                지휘 재현
              </button>
            )}
            <button onClick={() => c.update({ sections: b.sections.filter((y) => y !== x) })}>삭제</button>
          </div>
        ))}
    </Box>
  )
}
function Words({ s }: Props) {
  const c = s.coach
  const cues = s.song.lyrics?.cues ?? []
  const [index, go] = useState(Math.max(0, currentCue(cues, s.time)))
  const [cue, update] = useState<Cue>(cues[index] ?? { t: s.time, text: '' })
  const edit = (values: Partial<Cue>) =>
    update({
      ...cue,
      ...values,
      alignment: 't' in values || 'text' in values ? undefined : cue.alignment,
    })
  const end = cues[index + 1]?.t ?? s.duration
  const frames = s.song.guide?.frames
  const notes = useMemo(() => guideNotes(frames, s.prefs.a4), [frames, s.prefs.a4]).filter(
    (n) => n.t < end && n.end >= cue.t,
  )
  const save = () => {
    const next = cues.slice()
    next[index] = cue
    if (
      !cue.text.trim() ||
      cue.t < 0 ||
      cue.t >= s.duration ||
      next.some((x, i) => i !== index && x.t === cue.t)
    )
      return s.notify('발음과 겹치지 않는 시작 시간을 확인하세요.')
    void s.updateLyrics({ language: s.song.lyrics?.language ?? 'ko', cues: next.sort((a, b) => a.t - b.t) })
  }
  const estimate = cue.alignment
  const attack = cue.consonant ?? estimate?.consonant
  const ref = cue.vowel ?? estimate?.vowel ?? cue.t
  return (
    <Box
      title="가사·발음과 프레이징"
      detail="한 음절의 원문과 들리는 발음을 따로 남기세요. 음절을 기준으로 첫 자음과 모음, 받침을 추정합니다. 직접 지정한 시각이 우선합니다."
    >
      <button
        disabled={!s.song.guide || !cues.some((x) => /^[가-힣]$/.test(x.text))}
        onClick={() => void s.diction(false)}
      >
        가이드 발음 자동 정렬
      </button>
      {estimate && (
        <p>
          ZIPA 추정 /{estimate.phones}/　
          {estimate.consonant == null ? '초성 미확인' : '초성 ' + seconds(estimate.consonant, true)} · 모음{' '}
          {seconds(estimate.vowel!, true)}{' '}
          {estimate.coda != null && ' · 받침 ' + seconds(estimate.coda, true)} · 20 ms 단위에서 소리 변화로
          보정
        </p>
      )}
      <label>
        편집할 음절
        <select
          value={index}
          onChange={(e) => {
            const i = +e.target.value
            go(i)
            update(cues[i] ?? { t: s.time, text: '' })
          }}
        >
          {cues.map((v, i) => (
            <option key={i} value={i}>
              {seconds(v.t, true)}　{v.original || v.text}
            </option>
          ))}
          <option value={cues.length}>새 음절</option>
        </select>
      </label>
      <div className="fields">
        <Num title="시작 (초)" min={0} max={s.duration} value={cue.t} set={(t) => edit({ t })} step={0.01} />
        {(
          [
            ['original', '원문'],
            ['ipa', '국제음성기호 (IPA)'],
            ['text', '발음'],
            ['meaning', '뜻'],
            ['diction', '받침·연음·강세'],
            ['breath', '숨과 연결 A'],
            ['alternate', '숨과 연결 B'],
          ] as const
        ).map(([k, title]) => (
          <Field title={title} key={k} value={cue[k] ?? ''} set={(v) => edit({ [k]: v })} />
        ))}
        <Num
          title="첫 자음"
          min={0}
          max={s.duration}
          value={attack ?? cue.t}
          step={0.01}
          set={(consonant) => edit({ consonant })}
        />
        <Num
          title="모음 진입"
          min={0}
          max={s.duration}
          value={ref}
          step={0.01}
          set={(vowel) => edit({ vowel })}
        />
        <Num
          title="받침 진입"
          min={0}
          max={s.duration}
          value={cue.coda ?? estimate?.coda ?? end}
          step={0.01}
          set={(coda) => edit({ coda })}
        />
      </div>
      <p>
        자음에서 모음까지 {attack == null ? '미확인' : Math.round((ref - attack) * 1000) + ' ms'} ·{' '}
        {notes.length > 1 ? '멜리스마 후보' : '목표음'}　{notes.map((n) => n.text).join(' → ') || '확인 대기'}
      </p>
      <Check
        title="연습 화면에 숨 계획 B 사용"
        value={c.book.breathB}
        set={(breathB) => c.update({ breathB })}
      />
      <div className="tools">
        <button onClick={save}>음절 저장</button>
        {cues.some((x) => x.breath || x.alternate) && (
          <button onClick={() => c.start({ ...single, rounds: 2, alternate: true, rest: 2 })}>
            숨 계획 A와 B 연속 녹음
          </button>
        )}
        {attack != null && (
          <button
            onClick={() => s.setLoop([Math.max(0, attack - 0.12), Math.min(s.duration, ref + 0.25)], true)}
          >
            자음과 모음만 반복
          </button>
        )}
        {estimate && (
          <button
            onClick={() =>
              edit({ consonant: estimate.consonant, vowel: estimate.vowel, coda: estimate.coda })
            }
          >
            추정 위치를 편집에 복사
          </button>
        )}
        {notes
          .filter((_, i) => i % 3 === 0)
          .slice(0, 20)
          .map((n, i) => (
            <button
              key={n.t}
              onClick={() =>
                s.setLoop([n.t, Math.min(end, (notes[i * 3 + 2] ?? notes.at(-1)!).end + 0.08)], true)
              }
            >
              {i * 3 + 1}음부터 나눠 부르기
            </button>
          ))}
        {s.song.guide && <button onClick={() => s.open('lyrics')}>전체 발음 편집</button>}
      </div>
    </Box>
  )
}
export function SongPractice({ s }: Props) {
  const c = s.coach,
    b = c.book
  const tracks = c.related
  const assist = (g: number, a: number) => {
    s.gain('guide', g)
    s.gain('backing', a)
  }
  const keyboard = () => {
    const frames = s.song.guide?.frames
    const notes = guideNotes(frames, s.prefs.a4).map((n) => ({
      start: n.t,
      end: n.end,
      note: n.note,
    }))
    try {
      c.layer = piano(notes, '건반', s.prefs.a4).guide
      c.layerName = '건반'
      assist(0, 0)
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <>
      <Sections s={s} />
      <Structure s={s} />
      <Repetition s={s} />
      <Breakdown s={s} />
      <FollowSetup s={s} />
      <Box
        title="반주와 화음"
        detail="별도 녹음을 겹쳐 부르세요. 마이크 하나에 여러 성부가 섞인 경우에는 개별 평가를 건너뛰세요."
      >
        <div className="tools">
          <button onClick={() => assist(0.75, 0.8)}>가이드와 함께</button>
          <button onClick={keyboard} disabled={!s.song.guide}>
            건반만
          </button>
          <button
            onClick={() => {
              c.layer = undefined
              assist(0, 0.9)
            }}
          >
            반주만
          </button>
          <button
            onClick={() => {
              c.layer = undefined
              assist(0, 0)
            }}
          >
            무반주
          </button>
          <button onClick={() => s.open('mixer')}>믹스 조절</button>
          <button onClick={() => s.open('tempo')}>속도와 키</button>
        </div>
        <p>
          가이드 {Math.round(s.mix.guide * 100)}% · 반주 {Math.round(s.mix.backing * 100)}% · 겹친 보컬/건반{' '}
          {c.layer ? '켜짐' : '없음'}
        </p>
        <Pick
          title="연속 녹음할 파트"
          value={b.part}
          items={['주선율', '화음', '더블링']}
          set={(part) => c.update({ part })}
        />
        <div className="tools">
          {tracks.slice(0, 12).map((r) => (
            <button key={r.id} onClick={() => void c.reference(r, true).catch(s.error)}>
              {r.role} {new Date(r.created).toLocaleTimeString()} 겹치기
            </button>
          ))}
        </div>
        {c.layer && (
          <>
            <label>
              겹친 파트 음량
              <input
                type="range"
                min="0"
                max="1"
                step=".05"
                value={c.layerGain}
                onChange={(e) => {
                  c.layerGain = +e.target.value
                  s.emit()
                }}
              />
            </label>
            <button
              onClick={() => {
                c.layer = undefined
                s.emit()
              }}
            >
              겹친 파트 빼기
            </button>
          </>
        )}
      </Box>
      <Ensemble s={s} />
      <Words s={s} />
      <Diction s={s} />
      <ArtSongs s={s} />
      {!!s.song.lyrics?.cues.length && !s.free && (
        <Box
          title="같은 가사로 말과 노래"
          detail="한 구간에서 말의 강세를 듣고, 박에 맞춰 읽은 뒤 모음과 가사를 차례로 붙입니다."
        >
          <div className="tools">
            {['말로 읽기', '리듬 낭독', '모음 가창', '가사 가창'].map((label, i) => (
              <button
                key={label}
                onClick={() => {
                  const range = c.range
                  s.setLoop(range, true)
                  s.mix.guide = i === 2 ? 0.45 : 0
                  s.mix.backing = i === 0 ? 0 : 0.7
                  c.start({
                    ...single,
                    role: i < 2 ? '낭독' : '수강생',
                    intent: i < 2 ? label : '따라 부르기',
                    instruction: label,
                  })
                }}
              >
                {label} 녹음
              </button>
            ))}
          </div>
        </Box>
      )}
      <Box title="표현과 실전" detail="실전에서는 가이드와 반복을 끄고 처음부터 끝까지 녹음합니다.">
        <div className="fields">
          <Pick
            title="장르"
            value={b.genre}
            items={Object.keys(genres)}
            set={(genre) => c.update({ genre })}
          />
          <Pick
            title="의도"
            value={b.intent}
            items={['따라 부르기', '재해석', '즉흥 변주', '리듬만']}
            set={(intent) => c.update({ intent })}
          />
        </div>
        <p>{genres[b.genre].join(' · ')} 중 하나를 고르고 감정이 바뀌는 단어를 다르게 불러 보세요.</p>
        <Field
          title="감정·스타일 지시"
          value={b.expression}
          set={(expression) => {
            c.update({ expression })
            s.goal = expression
          }}
        />
        <Check
          title="자유 박자 · 고정 박자 판정 제외"
          value={b.freeTime}
          set={(freeTime) => c.update({ freeTime })}
        />
        <div className="tools">
          {(['가사', '화면 숨김'] as const).map((stage) => (
            <button
              key={stage}
              disabled={s.free || (stage === '가사' && !s.song.lyrics)}
              onClick={() => c.start({ ...single, role: '실전', stage })}
            >
              {stage} 완주
            </button>
          ))}
        </div>
      </Box>
      <ScoreFiles s={s} />
    </>
  )
}
