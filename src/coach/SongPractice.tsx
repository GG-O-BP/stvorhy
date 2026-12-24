import { Mic, BookOpen, Music2 } from 'lucide-react'
import { Command } from '../Command.tsx'
import { songTitle } from '../i18n/display.ts'
import { ui, format, term, locale } from '../i18n/index.ts'
import { FollowSetup } from './FollowPanel.tsx'
import { tr, title } from './tools/catalog.ts'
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
      collapsible={false}
      title={ui('듣고 따라 부르기')}
      detail={
        songTitle(s.song) +
        '　·　' +
        (s.activeLoop && s.loop ? stamp(s.loop) : ui('처음부터')) +
        (s.demo ? '　' + ui('·　합성 예시') : '')
      }
    >
      <div className="tools">
        {(['강사 시범', '낭독'] as const).map((role) => (
          <button
            key={role}
            aria-label={ui(role === '강사 시범' ? '강사 시범 녹음' : '낭독 녹음')}
            onClick={() => c.start({ ...single, role })}
          >
            {role === '강사 시범' ? <Mic /> : <BookOpen />}
            {term(role)}
          </button>
        ))}
      </div>
      {s.free ? (
        <small className="song-needed">
          <Music2 />
          {tr(
            '교대 훈련에는 가이드나 반주가 필요해요.',
            'Add a guide or backing track to alternate.',
            '交代練習にはガイドか伴奏が必要です。',
          )}
        </small>
      ) : (
        <>
          <label>
            {ui('먼저 들을 소리')}
            <select value={id} onChange={(e) => choose(e.target.value)}>
              <option value="">{ui('곡 가이드')}</option>
              {models.map((r) => (
                <option key={r.id} value={r.id}>
                  {term(r.role)} · {new Date(r.created).toLocaleString(locale)} · {r.seconds.toFixed(1)}
                  {ui('초')}
                </option>
              ))}
            </select>
          </label>
          <div className="fields">
            <Num
              title={ui('녹음 횟수')}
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
              title={ui('사이 휴식 (초)')}
              min={0}
              max={60}
              value={opts.rest}
              set={(rest) => set({ ...opts, rest })}
            />
            {opts.rounds > 1 && (
              <Num
                title={ui('한 단계에 부를 횟수')}
                min={1}
                max={Math.max(1, opts.rounds - 1)}
                value={opts.stepRepeats ?? 1}
                set={(stepRepeats) => set({ ...opts, stepRepeats })}
              />
            )}
            <Num
              title={(opts.stepRepeats ?? 1) > 1 ? ui('단계별 속도 변화 (%)') : ui('회당 속도 변화 (%)')}
              min={-100}
              max={100}
              value={Number((change * 100).toFixed(2))}
              step={0.01}
              set={(n) => set({ ...opts, increase: n / 100, targetTempo: undefined })}
            />
            {opts.rounds > 1 && (
              <Num
                title={ui('마지막 회 속도 (%)')}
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
            <Num
              title={ui('준비 박')}
              min={0}
              max={8}
              value={s.prefs.count}
              set={(count) => s.set({ count })}
            />
          </div>
          {s.song.backing && s.activeLoop && !!s.loop?.[0] && (
            <Num
              title={ui('녹음 전 반주 (박)')}
              min={0}
              max={32}
              value={opts.preRoll ?? 0}
              set={(preRoll) => set({ ...opts, preRoll })}
            />
          )}
          <Num
            title={(opts.stepRepeats ?? 1) > 1 ? ui('단계별 키 변화 (반음)') : ui('회당 키 변화 (반음)')}
            min={-12}
            max={12}
            value={opts.moveKey ?? 0}
            set={(moveKey) => set({ ...opts, moveKey })}
          />
          <Check
            title={ui('연속 녹음에서 가이드를 마지막 회까지 줄이기')}
            value={opts.fade}
            set={(fade) => set({ ...opts, fade })}
          />
          <Check
            title={ui('교대 시범을 첫 음으로 줄이기 · 여러 회면 두 번째부터')}
            value={!!opts.firstNote}
            set={(firstNote) => set({ ...opts, firstNote })}
          />
          <Check
            title={ui('각 녹음을 마친 뒤 내 소리 듣기')}
            value={opts.replay}
            set={(replay) => set({ ...opts, replay })}
          />
          <div className="round-plan">
            <div>
              <b>{ui('연속 녹음 순서')}</b>
              {!plan.issue && (
                <span>
                  {format(
                    '약 {}초 · 노래 {}초',
                    Math.ceil(timing.total),
                    Math.round(timing.singing * 10) / 10,
                  )}
                </span>
              )}
            </div>
            <table aria-label={ui('연속 녹음 회차별 조건')}>
              <thead>
                <tr>
                  <th scope="col">{ui('회차')}</th>
                  <th scope="col">{ui('속도')}</th>
                  <th scope="col">{ui('키')}</th>
                  <th scope="col">{ui('가이드')}</th>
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
                      {r.guide ? Math.round(100 * r.guide) + '%' : ui('끔')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.issue ? (
              <div role="alert">
                <b>{term(plan.issue)}</b>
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
                    {plan.rows.length}
                    {ui('회까지만 부르기')}
                  </button>
                )}
              </div>
            ) : (
              <small>
                {ui(
                  opts.replay
                    ? '준비와 휴식, 다시 듣기를 합친 시간입니다. 파일 처리 시간은 제외합니다.'
                    : '준비와 휴식을 합친 시간입니다. 파일 처리 시간은 제외합니다.',
                )}
              </small>
            )}
            <small>
              {ui('시범과 교대하면 먼저 듣고 가이드 없이 부릅니다. 준비 박이 0이면 교대할 때 2박을 셉니다.')}
            </small>
          </div>
          <div className="tools">
            <button
              className="primary"
              disabled={!!plan.issue || (!demo && !s.song.guide) || (!!demo && moving)}
              onClick={() => void start(true).catch(s.error)}
            >
              {ui('시범 → 내 차례')}
            </button>
            <button disabled={!!plan.issue} onClick={() => void start(false).catch(s.error)}>
              {ui('연속 녹음 시작')}
            </button>
          </div>
          {demo && moving && (
            <p>
              {ui(
                '강사 시범은 녹음한 키와 속도에서만 교대할 수 있습니다. 먼저 들을 소리를 곡 가이드로 바꾸거나 키와 속도 변화를 0으로 두세요.',
              )}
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
  const [label, set] = useState(ui('후렴')),
    [range, move] = useState<Segment>(c.range)
  const [lead, before] = useState(0),
    [tail, after] = useState(0)
  const [part, select] = useState('후렴')
  const entry = { ...c.setting, range, label: label.trim(), lead, tail }
  const sections = b.sections.filter((x) => x.source === s.song.uid)
  const marks = b.holds.filter((x) => x.source === s.song.uid)
  const invalid = !entry.label || range[1] - range[0] < 0.2
  return (
    <Box
      collapsible={!s.hasAudio}
      title={ui('구간 지도')}
      detail={ui('시간은 초 단위입니다. 키, 속도, 믹스와 준비 박도 함께 저장합니다.')}
    >
      <div className="tools">
        {['인트로', '벌스', '프리코러스', '후렴', '브리지', '아웃트로'].map((p) => (
          <button
            key={p}
            aria-pressed={part === p}
            onClick={() => {
              select(p)
              set(term(p))
            }}
          >
            {term(p)}
          </button>
        ))}
      </div>
      <Field title={ui('구간 이름')} value={label} set={set} />
      <div className="fields">
        <Num
          title={ui('시작')}
          min={0}
          max={s.duration}
          value={range[0]}
          step={0.01}
          set={(n) => move([n, range[1]])}
        />
        <Num
          title={ui('끝')}
          min={0}
          max={s.duration}
          value={range[1]}
          step={0.01}
          set={(n) => move([range[0], n])}
        />
        <Num title={ui('앞 여유')} min={0} max={60} value={lead} set={before} step={0.1} />
        <Num title={ui('끝 여유')} min={0} max={60} value={tail} set={after} step={0.1} />
      </div>
      <div className="tools">
        <Command
          symbol="save"
          label={ui('구간 저장')}
          disabled={invalid}
          onClick={() => c.update({ sections: [...b.sections, { ...entry, id: crypto.randomUUID() }] })}
        />
        <button disabled={invalid} onClick={() => c.loadSetting(entry, lead, tail)}>
          {ui('이 구간 연습')}
        </button>
        <button onClick={() => s.setLoop()}>{ui('반복 해제')}</button>
        <button
          disabled={!s.song.guide && !s.song.backing}
          onClick={() => {
            s.open(null)
            s.conduct()
          }}
        >
          {ui('반주 지휘')}
        </button>
      </div>
      {c.direction && c.direction.source === s.song.uid && (
        <div className="tools">
          <button
            disabled={!label.trim()}
            onClick={() => {
              const v = c.direction!
              if (c.update({ sections: [...b.sections, { ...v, label: label.trim() + ' ' + ui('· 지휘') }] }))
                c.direction = undefined
            }}
          >
            {ui('방금 지휘 저장 ·')} {c.direction.commands!.length}
            {ui('개 변화')}
          </button>
          <small>
            {ui(
              '이름, 시작·끝, 속도 변화, 가이드 크기와 늘임표를 보관합니다. 중간에 멈춘 뒤에는 마지막 속도로 이어집니다.',
            )}
          </small>
        </div>
      )}
      <details>
        <summary>
          {ui('늘임표와 대기 신호 ·')} {marks.length}
        </summary>
        <p>
          {ui(
            '일반 재생 중에 이 시각에서 멈춥니다. 다시 재생하면 이어집니다. 녹음과 실전은 계속 진행합니다.',
          )}
        </p>
        <button
          disabled={range[1] >= s.duration - 0.02}
          onClick={() => c.update({ holds: [...b.holds, { source: s.song.uid!, t: range[1] * c.tempo }] })}
        >
          {ui('구간 끝에 대기 신호 추가')}
        </button>
        {marks.map((mark, i) => (
          <button key={i} onClick={() => c.update({ holds: b.holds.filter((y) => y !== mark) })}>
            {seconds(mark.t / c.tempo, true)} {ui('신호 삭제')}
          </button>
        ))}
      </details>
      {sections
        .sort((a, b) => a.range[0] * a.tempo - b.range[0] * b.tempo)
        .map((x) => (
          <div className="coach-item" key={x.id}>
            <button onClick={() => c.loadSetting(x, x.lead, x.tail)}>
              {x.label} · {stamp(x.range)} · {format('{}키', x.key)} {x.tempo.toFixed(2)}×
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
                {ui('지휘 재현')}
              </button>
            )}
            <Command
              onClick={() => c.update({ sections: b.sections.filter((y) => y !== x) })}
              symbol="delete"
              label={ui('삭제')}
            />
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
      ...('text' in values && values.text !== cue.text
        ? { mora: undefined, kana: undefined, allowed: undefined }
        : {}),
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
    void s.updateLyrics({ language: s.song.lyrics?.language ?? 'ja', cues: next.sort((a, b) => a.t - b.t) })
  }
  const estimate = cue.alignment
  const attack = cue.consonant ?? estimate?.consonant
  const ref = cue.vowel ?? estimate?.vowel ?? cue.t
  return (
    <Box
      title={ui('가사·발음과 프레이징')}
      detail={ui(
        '원문과 들리는 발음을 따로 남기세요. 첫 자음·모음·끝 자음은 추정값이며 직접 지정한 시각이 우선합니다.',
      )}
    >
      <button
        disabled={!s.song.guide || !cues.some((x) => x.mora || x.kana || /^[가-힣ぁ-んァ-ヶ]$/.test(x.text))}
        onClick={() => void s.diction(false)}
      >
        {ui('가이드 발음 자동 정렬')}
      </button>
      {estimate && (
        <p>
          {ui('ZIPA 추정 /')}
          {estimate.phones}/　
          {estimate.consonant == null
            ? ui('첫 자음 미확인')
            : ui('첫 자음') + ' ' + seconds(estimate.consonant, true)}{' '}
          {ui('· 모음')} {seconds(estimate.vowel!, true)}{' '}
          {estimate.coda != null && ' ' + ui('· 끝 자음') + ' ' + seconds(estimate.coda, true)}{' '}
          {ui('· 20 ms 단위에서 소리 변화로 보정')}
        </p>
      )}
      <label>
        {ui('편집할 음절')}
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
          <option value={cues.length}>{ui('새 음절')}</option>
        </select>
      </label>
      <div className="fields">
        <Num
          title={ui('시작 (초)')}
          min={0}
          max={s.duration}
          value={cue.t}
          set={(t) => edit({ t })}
          step={0.01}
        />
        {(
          [
            ['original', '원문'],
            ['ipa', '국제음성기호 (IPA)'],
            ['text', '발음'],
            ['meaning', '뜻'],
            ['diction', '장음·연결·강세'],
            ['breath', '숨과 연결 A'],
            ['alternate', '숨과 연결 B'],
          ] as const
        ).map(([k, title]) => (
          <Field title={term(title)} key={k} value={cue[k] ?? ''} set={(v) => edit({ [k]: v })} />
        ))}
        <Num
          title={ui('첫 자음')}
          min={0}
          max={s.duration}
          value={attack ?? cue.t}
          step={0.01}
          set={(consonant) => edit({ consonant })}
        />
        <Num
          title={ui('모음 진입')}
          min={0}
          max={s.duration}
          value={ref}
          step={0.01}
          set={(vowel) => edit({ vowel })}
        />
        <Num
          title={ui('끝 자음 진입')}
          min={0}
          max={s.duration}
          value={cue.coda ?? estimate?.coda ?? end}
          step={0.01}
          set={(coda) => edit({ coda })}
        />
      </div>
      <p>
        {ui('자음에서 모음까지')} {attack == null ? ui('미확인') : Math.round((ref - attack) * 1000) + ' ms'}{' '}
        · {notes.length > 1 ? ui('멜리스마 후보') : ui('목표음')}　
        {notes.map((n) => n.text).join(' → ') || ui('확인 대기')}
      </p>
      <Check
        title={ui('연습 화면에 숨 계획 B 사용')}
        value={c.book.breathB}
        set={(breathB) => c.update({ breathB })}
      />
      <div className="tools">
        <button onClick={save}>{ui('음절 저장')}</button>
        {cues.some((x) => x.breath || x.alternate) && (
          <button onClick={() => c.start({ ...single, rounds: 2, alternate: true, rest: 2 })}>
            {ui('숨 계획 A와 B 연속 녹음')}
          </button>
        )}
        {attack != null && (
          <button
            onClick={() => s.setLoop([Math.max(0, attack - 0.12), Math.min(s.duration, ref + 0.25)], true)}
          >
            {ui('자음과 모음만 반복')}
          </button>
        )}
        {estimate && (
          <button
            onClick={() =>
              edit({ consonant: estimate.consonant, vowel: estimate.vowel, coda: estimate.coda })
            }
          >
            {ui('추정 위치를 편집에 복사')}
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
              {format('{}음부터 나눠 부르기', i * 3 + 1)}
            </button>
          ))}
        {s.song.guide && <button onClick={() => s.open('lyrics')}>{ui('전체 발음 편집')}</button>}
      </div>
    </Box>
  )
}
export function SongPractice({ s }: Props) {
  const c = s.coach,
    b = c.book
  const tracks = c.related
  const [other, showOther] = useState(false)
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
      {!s.hasAudio && (
        <div className="tools">
          <Command
            symbol="import"
            label={ui('곡 불러오기')}
            className="primary"
            disabled={s.liveOn || s.waiting}
            onClick={() => s.open('import')}
          />
          <Command
            symbol="library"
            label={ui('곡 보관함')}
            disabled={s.liveOn || s.waiting}
            onClick={() => s.open('library')}
          />
        </div>
      )}
      <Sections s={s} />
      <Structure s={s} />
      <Repetition s={s} />
      <Breakdown s={s} />
      <FollowSetup s={s} />
      <Box
        title={ui('반주와 화음')}
        detail={ui(
          '별도 녹음을 겹쳐 부르세요. 마이크 하나에 여러 성부가 섞인 경우에는 개별 평가를 건너뛰세요.',
        )}
      >
        <div className="tools">
          <button onClick={() => assist(0.75, 0.8)}>{ui('가이드와 함께')}</button>
          <button onClick={keyboard} disabled={!s.song.guide}>
            {ui('건반만')}
          </button>
          <button
            onClick={() => {
              c.layer = undefined
              assist(0, 0.9)
            }}
          >
            {ui('반주만')}
          </button>
          <button
            onClick={() => {
              c.layer = undefined
              assist(0, 0)
            }}
          >
            {ui('무반주')}
          </button>
          <button onClick={() => s.open('mixer')}>{ui('믹스 조절')}</button>
          <button onClick={() => s.open('tempo')}>{ui('속도와 키')}</button>
        </div>
        <p>
          {ui('가이드')} {Math.round(s.mix.guide * 100)}
          {ui('% · 반주')} {Math.round(s.mix.backing * 100)}
          {ui('% · 겹친 보컬/건반')} {c.layer ? ui('켜짐') : ui('없음')}
        </p>
        <Pick
          title={ui('연속 녹음할 파트')}
          value={b.part}
          items={['주선율', '화음', '더블링']}
          set={(part) => c.update({ part })}
        />
        <div className="tools">
          {tracks.slice(0, 12).map((r) => (
            <button key={r.id} onClick={() => void c.reference(r, true).catch(s.error)}>
              {term(r.role)} {new Date(r.created).toLocaleTimeString(locale)} {ui('겹치기')}
            </button>
          ))}
        </div>
        {c.layer && (
          <>
            <label>
              {ui('겹친 파트 음량')}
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
              {ui('겹친 파트 빼기')}
            </button>
          </>
        )}
      </Box>
      <Ensemble s={s} />
      <Box
        title={title('JP')}
        detail={tr(
          '스토푸리 소절 또는 내 곡으로 읽기와 노래를 연결합니다.',
          'Connect speech to singing with a Strawberry Prince phrase or your own song.',
          'すとぷりの一節や自分の曲で朗読から歌唱へ。',
        )}
      >
        <div className="tools">
          {['JP', 'N033', 'N042', 'N142'].map((id, i) => (
            <button className={i === 0 ? 'primary' : ''} key={id} onClick={() => c.browse(id, c.range)}>
              {title(id)}
            </button>
          ))}
        </div>
      </Box>
      <Words s={s} />
      <Diction s={s} />
      <details className="classic-study" onToggle={(e) => showOther(e.currentTarget.open)}>
        <summary>
          {tr(
            '별도 수업 · 독일어·프랑스어 가곡',
            'Separate lessons · German & French art songs',
            '別教材・ドイツ語とフランス語の歌曲',
          )}
        </summary>
        {other && <ArtSongs s={s} />}
      </details>
      {!!s.song.lyrics?.cues.length && !s.free && (
        <Box
          title={ui('같은 가사로 말과 노래')}
          detail={ui('한 구간에서 말의 강세를 듣고, 박에 맞춰 읽은 뒤 모음과 가사를 차례로 붙입니다.')}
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
                {ui((['말로 읽기 녹음', '리듬 낭독 녹음', '모음 가창 녹음', '가사 가창 녹음'] as const)[i])}
              </button>
            ))}
          </div>
        </Box>
      )}
      <Box
        title={ui('표현과 실전')}
        detail={ui('실전에서는 가이드와 반복을 끄고 처음부터 끝까지 녹음합니다.')}
      >
        <div className="fields">
          <Pick
            title={ui('장르')}
            value={b.genre}
            items={Object.keys(genres)}
            set={(genre) => c.update({ genre })}
          />
          <Pick
            title={ui('의도')}
            value={b.intent}
            items={['따라 부르기', '재해석', '즉흥 변주', '리듬만']}
            set={(intent) => c.update({ intent })}
          />
        </div>
        <p>
          {genres[b.genre].map((v) => term(v)).join(' · ')}{' '}
          {ui('중 하나를 고르고 감정이 바뀌는 단어를 다르게 불러 보세요.')}
        </p>
        <Field
          title={ui('감정·스타일 지시')}
          value={b.expression}
          set={(expression) => {
            c.update({ expression })
            s.goal = expression
          }}
        />
        <Check
          title={ui('자유 박자 · 고정 박자 판정 제외')}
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
              {term(stage)} {ui('완주')}
            </button>
          ))}
        </div>
      </Box>
      <ScoreFiles s={s} />
    </>
  )
}
