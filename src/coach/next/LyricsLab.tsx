import { useMemo, useState } from 'react'
import type { Segment } from '../../audio/core.ts'
import { read } from '../../history.ts'
import { Field, Check, Num } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import { joinAudio } from '../tools/audio.ts'
import { passages } from '../notes.ts'
import { selectedFrames, percentile, voiced } from '../analysis.ts'
import { title, label, tr } from '../tools/catalog.ts'
import { regionCues } from '../tools/words.ts'
import { record } from '../tools/Next.tsx'
import { daysAfter, amend } from '../tools/log.ts'
import { Choose, Trace, context, span, needVoice, type ToolProps } from '../tools/shared.tsx'
import {
  partitionWord,
  beatLocation,
  blanks,
  cueLead,
  denseMora,
  phraseSlots,
  slotID,
  vowelSpan,
} from './mora.ts'
import { japaneseCue } from './jpReview.ts'
import { PhraseStarter, JapaneseMaterials } from './Japanese.tsx'
import { ReadLayers, CueEditor, Undo, changeCues } from './ReadingEditor.tsx'
import { Contrast, SpeechSteps } from './SpeechSteps.tsx'

const syllables = (p: ToolProps) => regionCues(p.s.song.lyrics?.cues ?? [], p.r, p.s.song.duration)
function Memory(p: ToolProps) {
  const { s, r } = p,
    { here, c, guide, listen, add } = context(p)
  const slots = phraseSlots(s.song, r)
  const recent = here.filter((e) => e.tag === '▢' && e.range[0] === r[0] && e.range[1] === r[1])
  const [lock, pin] = useState(!!c.taskId),
    [task, select] = useState(c.taskId ?? '')
  const [shown, reveal] = useState<number[]>([])
  const [unit, choose] = useState(recent[0]?.text === 'word' ? 'word' : 'mora')
  const turn = recent.filter((e) => e.text === unit && !e.link).length
  const items =
    unit === 'mora'
      ? slots.map((q) => ({ text: q.m.kana, range: q.range, id: slotID(q) }))
      : syllables(p).map(({ cue, i, end }) => ({
          text: cue.original || cue.text,
          range: [cue.t, end] as Segment,
          id: i + '-word',
        }))
  const missed = items.flatMap((q, i) =>
    here.find((e) => ['?', '✓'].includes(e.tag) && e.link === q.id)?.tag === '?' ? [i] : [],
  )
  const fixed = lock ? task.trim() : ''
  // Rating one answer must never change a different hidden cell in the same quiz.
  const hidden = useMemo(
    () => blanks(items.length, turn, missed, fixed),
    [items.length, turn, fixed, unit, s.song.uid, ...r],
  )
  return (
    <>
      <div className="tools">
        {['모라|Mora|モーラ', '단어|Word|単語'].map((x, i) => (
          <button
            key={x}
            aria-pressed={(unit === 'mora') === !i}
            onClick={() => {
              choose(i ? 'word' : 'mora')
              reveal([])
            }}
          >
            {label(x)}
          </button>
        ))}
        <Check
          title={tr('같은 과제로 고정', 'Keep this assignment', '同じ課題で固定')}
          value={lock}
          set={(value) => {
            pin(value)
            reveal([])
          }}
        />
      </div>
      {lock && (
        <Field
          title={tr('과제 식별자', 'Assignment ID', '課題ID')}
          value={task}
          set={(v) => {
            select(v)
            reveal([])
          }}
        />
      )}
      <p>
        {tr(
          '가린 자리를 눌러 확인하세요. 놓친 소리는 다음 복습에 다시 넣습니다.',
          'Reveal a blank. Misses return in later reviews.',
          '空欄を押して確認。苦手な音は再出題します。',
        )}
      </p>
      <div className="jp-units">
        {items.map((q, i) =>
          hidden.includes(i) ? (
            <button key={i} onClick={() => reveal([...shown, i])} aria-expanded={shown.includes(i)}>
              {shown.includes(i) ? q.text : '▢ ' + (i + 1)}
            </button>
          ) : (
            <span key={i}>{q.text}</span>
          ),
        )}
      </div>
      {hidden
        .filter((i) => shown.includes(i))
        .map((i) => {
          const q = items[i]
          return (
            <div key={i} className="tools">
              <b>{q.text}</b>
              {listen(guide, q.range)}
              {['?', '✓'].map((tag) => (
                <button
                  key={tag}
                  aria-pressed={here.find((e) => ['?', '✓'].includes(e.tag) && e.link === q.id)?.tag === tag}
                  onClick={() =>
                    add({
                      tag,
                      text: q.text,
                      link: q.id,
                      range: q.range,
                      due: tag === '?' ? daysAfter(Date.now(), 1) : undefined,
                    })
                  }
                >
                  {tag === '?' ? tr('놓침', 'Missed', '忘れた') : tr('기억함', 'Recalled', '覚えた')}
                </button>
              ))}
            </div>
          )
        })}
      <div className="tools">
        {listen(guide, r, tr('▶ 정답 듣기', '▶ Hear answer', '▶ 答えを聴く'))}
        <button
          disabled={!items.length || (lock && !fixed)}
          onClick={() => {
            if (add({ tag: '▢', text: unit, values: hidden, link: fixed || undefined })) {
              reveal([])
            }
          }}
        >
          {fixed
            ? tr('같은 문제 다시', 'Repeat question', '同じ問題')
            : tr('다음 빈칸', 'Next blanks', '次の穴埋め')}
        </button>
        <button
          disabled={!guide || !items.length || (lock && !fixed)}
          onClick={() =>
            record(
              p,
              { tag: '記', text: unit, values: hidden, link: fixed || undefined },
              { hideLyrics: true, silentGuide: true, aid: '가사 숨김' },
              r,
            )
          }
        >
          ● {tr('가사 없이 부르기', 'Sing from memory', '歌詞なしで歌う')}
        </button>
      </div>
      {!items.length && context(p).go('N037')}
    </>
  )
}

function Entry(p: ToolProps) {
  const { song, c, guide, listen, here, voice } = context(p)
  const rows = syllables(p),
    words = p.id === 'N036'
  const last = here.find((e) => e.take && e.take === p.s.current?.id && (e.values?.length ?? 0) >= 3)
  const [pick, choose] = useState(() => {
      const current = rows.findIndex((x) => x.i === last?.values?.[0])
      return current >= 0 ? current : Math.floor(Math.random() * rows.length)
    }),
    [hint, used] = useState(false)
  const q = rows[pick] ?? rows[0],
    x = q.cue
  const [lead, move] = useState(last?.values?.[2] || 0.5),
    [duration, set] = useState(last?.values?.[3] ?? 0.28),
    [model, select] = useState(last?.link ?? ''),
    [enabled, enable] = useState(!words || last?.tag !== '무힌트'),
    [showText, reveal] = useState(false)
  const before = cueLead(lead, p.s.prefs.bpm, c.tempo)
  const current = !words && last?.values?.[0] === q.i
  const previous = song.lyrics!.cues[q.i - 1]
  const textHint = showText && !words
  const r: Segment = [x.t, Math.min(song.duration, Math.max(q.end, x.t + 0.25), x.t + 12)]
  const takes = c
    .overlapping([x.t, x.t + duration])
    .filter(
      (t) =>
        ['강사 시범', '수강생', '낭독'].includes(t.role ?? '') &&
        t.conditions!.range[0] <= x.t + 0.02 &&
        t.conditions!.range[1] > x.t + 0.06,
    )
  const teacher = takes.find((t) => t.id === model) ?? takes[0]
  const clip: Segment = [
    x.t,
    Math.min(q.end, x.t + duration, x.t + before - 0.004, teacher?.conditions?.range[1] ?? Infinity),
  ]
  const entry = async () => {
    const take = words && enabled && teacher ? (await read(teacher.id))?.student : undefined
    if (p.s.song !== song || p.s.liveOn || c.tool !== p.id) return
    const samples = take && excerpt(take, clip)
    if (words && enabled && !samples?.length)
      return p.s.notify(
        tr(
          '첫말이 녹음된 테이크를 고르세요.',
          'Choose a take that includes this word.',
          'この語のある録音を選んでください。',
        ),
      )
    const consonant = hint ? undefined : guide && excerpt(guide, [x.t, Math.min(x.t + 0.085, q.end)])
    const wordCue = words
      ? samples
        ? { samples, before }
        : undefined
      : consonant
        ? { samples: consonant, before: cueLead(0.5, p.s.prefs.bpm, c.tempo) }
        : undefined
    const aid = words
      ? enabled
        ? '첫말 ' + lead
        : '무힌트'
      : [hint ? '앞 구절' : consonant ? '첫소리' : '', textHint ? '가사' : ''].filter(Boolean).join(' + ') ||
        '무힌트'
    record(
      p,
      {
        tag: aid,
        link: words && enabled ? teacher?.id : undefined,
        text: x.original || x.text,
        values: [q.i, Number(hint || textHint), words && enabled ? lead : 0, duration],
      },
      { hideLyrics: true, silentGuide: true, wordCue, aid },
      r,
    )
  }
  return (
    <>
      <Choose
        name={tr('진입 위치', 'Entry', '歌い出し')}
        value={String(q.i)}
        items={rows.map((z) => [
          String(z.i),
          span([z.cue.t, z.end]) + (words || showText ? ' · ' + (z.cue.original || z.cue.text) : ''),
        ])}
        set={(v) => {
          choose(rows.findIndex((z) => z.i === +v))
          used(false)
          select('')
        }}
      />
      {words ? (
        <>
          <Check
            title={tr(
              '연습 힌트 켜기 · 실전에는 끄기',
              'Practice cue · off for performance',
              '練習キュー・本番ではオフ',
            )}
            value={enabled}
            set={enable}
          />
          {enabled && (
            <>
              {!teacher ? (
                needVoice()
              ) : (
                <>
                  <Choose
                    name={tr('첫말 녹음', 'Word source', '語頭の録音')}
                    items={takes.map((t) => [
                      t.id,
                      (t.alias || t.title) + ' · ' + new Date(t.created).toLocaleString(),
                    ])}
                    value={teacher.id}
                    set={select}
                  />
                  <div className="fields">
                    <Num
                      title={tr('앞당길 박', 'Beats early', '先行拍数')}
                      value={lead}
                      min={0.25}
                      max={4}
                      step={0.25}
                      set={move}
                    />
                    <Num
                      title={tr('첫말 길이 (초)', 'Clip (s)', '長さ（秒）')}
                      value={duration}
                      min={0.05}
                      max={1.5}
                      step={0.01}
                      set={set}
                    />
                  </div>
                  {listen(teacher, [x.t, Math.min(clip[1], x.t + before)], '▶ ' + x.text)}
                  <small>
                    {Math.round(1000 * before)} ms · {tr('실제 힌트 길이', 'Cue length', 'ヒント長')}{' '}
                    {Math.round(1000 * (clip[1] - clip[0]))} ms ·{' '}
                    {tr(
                      '이어폰으로 들어 주세요. 녹음 직전에 힌트가 끝납니다.',
                      'Use headphones. Cue ends before capture.',
                      'イヤホンを使用。録音前に終了します。',
                    )}
                  </small>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="tools">
            <button
              disabled={rows.length < 2}
              onClick={() => {
                choose((pick + 1 + Math.floor(Math.random() * (rows.length - 1))) % rows.length)
                used(false)
                reveal(false)
              }}
            >
              {tr('다른 시작점 뽑기', 'New starting point', '別の開始位置')}
            </button>
            {!showText && (
              <button onClick={() => reveal(true)}>{tr('가사 힌트', 'Reveal lyrics', '歌詞ヒント')}</button>
            )}
            {previous && guide && (
              <button
                onClick={() => {
                  used(true)
                  p.player.play('↶', [guide], [Math.max(0, previous.t, x.t - 4), x.t])
                }}
              >
                {tr('앞 구절 힌트', 'Previous cue', '前の歌詞を聴く')}
              </button>
            )}
          </div>
          <small>
            {showText
              ? tr('가사 도움 기록', 'Lyric hint recorded', '歌詞のヒント使用')
              : hint
                ? tr('앞 구절 도움 기록', 'Prior hint recorded', '前の歌詞のヒント使用')
                : guide
                  ? tr('첫소리만 듣고 시작', 'Enter after the initial sound', '語頭を聴いて開始')
                  : tr('힌트 없이 시작', 'No hint', 'ヒントなし')}
          </small>
        </>
      )}
      <button
        className="primary"
        disabled={(words && enabled && (!teacher || clip[1] <= clip[0])) || r[1] - r[0] < 0.25}
        onClick={() => void entry().catch(p.s.error)}
      >
        ● {span(r)} · {tr('여기서 부르기', 'Sing from here', 'ここから歌う')}
      </button>
      {last && voice && last.values?.[0] === q.i && (
        <div className="tools">
          {listen(voice, last.range)}
          <b>
            {last.text} · {last.tag}
          </b>
          {[true, false].map((ok) => (
            <button
              key={String(ok)}
              aria-pressed={last.done === ok}
              onClick={() => amend(p.s, last, { done: ok })}
            >
              {ok ? tr('기억함', 'Recalled', '覚えた') : tr('다시 연습', 'Practice again', '要復習')}
            </button>
          ))}
        </div>
      )}
      {here
        .filter((e) => (e.values?.length ?? 0) >= 3 && e.values?.[0] === q.i)
        .slice(0, 8)
        .map((e) => (
          <small key={e.id}>
            {span(e.range)} · {(words || current || showText) && e.text} · {e.tag}{' '}
            {e.done == null ? '—' : e.done ? '✓' : '↻'}
          </small>
        ))}
    </>
  )
}
function Details(p: ToolProps) {
  const rows = syllables(p),
    [sel, choose] = useState(rows[0].i)
  const word = rows.find((x) => x.i === sel) ?? rows[0]
  return (
    <>
      <Choose
        name={tr('가사 위치', 'Lyric position', '歌詞の位置')}
        items={rows.map((x) => [String(x.i), x.cue.t.toFixed(2) + ' · ' + (x.cue.original || x.cue.text)])}
        value={String(word.i)}
        set={(v) => choose(+v)}
      />
      <Word p={p} key={p.id + word.i + JSON.stringify(word.cue) + word.end} word={word} />
    </>
  )
}
function Word({ p, word }: { p: ToolProps; word: ReturnType<typeof syllables>[number] }) {
  const { s, id } = p,
    { song, guide, voice, take, listen, go, c } = context(p)
  const { cue: x, i, end } = word
  const range: Segment = [x.t, end],
    typ = id === 'N038',
    vowel = id === 'N039'
  const [accent, setAccent] = useState(x.accent ?? ''),
    [stress, stressAt] = useState(!!x.stress),
    [strong, markBeat] = useState(x.strongBeat == null ? '' : x.strongBeat ? '1' : '0'),
    [allow, permit] = useState(!!x.adlib),
    [response, reply] = useState(!!x.response)
  const [min, minimum] = useState(Math.max(1, x.repeat?.[0] ?? 1)),
    [max, maximum] = useState(x.repeat?.[1] ?? 1)
  const [nucleus, start] = useState(x.vowel ?? x.t),
    [turn, move] = useState(x.turns?.[0] ?? (x.t + end) / 2),
    [last, finish] = useState(x.coda ?? end)
  const [desired, expect] = useState(x.diction ?? '')
  const [model, setModel] = useState('')
  const options = c
    .overlapping(range)
    .filter(
      (t) =>
        t.id !== take?.id &&
        ['낭독', '강사 시범'].includes(t.role ?? '') &&
        t.conditions!.range[0] <= range[0] + 0.04 &&
        t.conditions!.range[1] >= range[1] - 0.04,
    )
  const teacher = options.find((x) => x.id === model) ?? options[0]
  const notes = passages(guide?.frames ?? [], range)
  const [listening, hear] = useState<{ db: number; sec: number; id: string }>()
  const point = (v: NonNullable<typeof guide>) => {
    const f = selectedFrames(v.frames, range).filter(voiced)
    if (!f.length) return
    return { db: percentile(f.map((n) => n.level)), sec: f.at(-1)!.t - f[0].t + 0.016 }
  }
  const level = voice ? point(voice) : undefined
  const ready = take?.conditions?.input?.agc === false && teacher?.conditions?.input?.agc === false
  const audition = async (pair = false) => {
    const track = (await read(teacher.id)).student
    if (!track || s.song !== song || c.tool !== p.id) return
    const v = point(track)
    hear(v && { ...v, id: teacher.id })
    const a = excerpt(track, range),
      b = voice && excerpt(voice, range)
    if (pair && a && b) p.player.play('▶ A → B', [joinAudio([a, b], 0.25)], range)
    else p.player.play('▶ A', [track], range)
  }
  const save = async () => {
    if (x.locked) return
    const patch = typ
      ? { accent, stress, strongBeat: strong === '' ? undefined : strong === '1' }
      : vowel
        ? { vowel: nucleus, turns: [turn], coda: last, diction: desired, melisma: notes.map((n) => n.start) }
        : { adlib: allow, response, repeat: [allow || response ? 0 : min, max] as Segment }
    await changeCues(
      p,
      song.lyrics!.cues.map((v, k) => (k === i ? { ...v, ...patch } : v)),
    )
  }
  const stable = vowelSpan({ ...x, vowel: nucleus, coda: last, turns: [turn] }, end)
  const beat = beatLocation(song.sheet, x.vowel ?? x.t, s.prefs.bpm, c.tempo)
  const [left, setLeft] = useState(''),
    [right, setRight] = useState(''),
    [split, divide] = useState<number>()
  const boundary = split ?? (x.t + end) / 2
  const newCues = partitionWord(song.lyrics!.cues, i, boundary, left, right, song.duration)
  return (
    <>
      <ReadLayers cue={x} />
      <div className="tools">
        {listen(guide, range, tr('▶ 가이드', '▶ Guide', '▶ ガイド'))}
        {listen(voice, range, tr('▶ 내 소리', '▶ My voice', '▶ 自分'))}
      </div>
      {id === 'N037' ? (
        <>
          <CueEditor p={p} index={i} key={i + JSON.stringify(x)} />
          {!x.locked && (
            <details>
              <summary>{tr('두 언어로 줄 나누기', 'Split into two languages', '二言語に分割')}</summary>
              <p>
                {tr(
                  '두 부분의 원문과 시작 시각을 먼저 지정한 다음 각각 언어와 독음을 정하세요. 기존 발음 표시는 직전 편집 취소로 복구할 수 있어요.',
                  'Split, then set each language and reading. Undo restores the previous cues.',
                  '分割後に各言語と読みを選択。元に戻せます。',
                )}
              </p>
              <Field title={tr('앞 단어', 'First word', '前の単語')} value={left} set={setLeft} />
              <Field title={tr('뒤 단어', 'Second word', '後の単語')} value={right} set={setRight} />
              <Num
                title={tr('언어가 바뀌는 초', 'Change at (s)', '切替（秒）')}
                min={x.t + 0.005}
                max={end - 0.005}
                step={0.005}
                value={boundary}
                set={divide}
              />
              <div className="tools">
                {listen(guide, [x.t, boundary])}
                {listen(guide, [boundary, end])}
                <button
                  disabled={!newCues}
                  onClick={() => {
                    if (newCues) void changeCues(p, newCues).catch(s.error)
                  }}
                >
                  {tr('확인한 시각에서 나누기', 'Split at this time', 'この時刻で分割')}
                </button>
              </div>
            </details>
          )}
        </>
      ) : (
        <>
          {typ ? (
            <>
              <Trace r={range} lines={[guide?.frames, voice?.frames]} />
              <Field
                title={tr(
                  '말할 때의 높낮이 · 예 LHH',
                  'Speech accent · e.g. LHH',
                  '話す時のアクセント・例 LHH',
                )}
                value={accent}
                set={setAccent}
              />
              <Check
                title={tr('문장 안에서 이 단어 강조', 'Emphasize word in sentence', '文の中で強調')}
                value={stress}
                set={stressAt}
              />
              <Choose
                name={tr('음악의 강박', 'Musical accent', '音楽の強拍')}
                value={strong}
                set={markBeat}
                items={[
                  ['', tr('박자 위치만 보기', 'Show beat only', '拍位置のみ')],
                  ['1', tr('강박', 'Strong', '強拍')],
                  ['0', tr('약박', 'Weak', '弱拍')],
                ]}
              />
              <p>
                {song.sheet
                  ? tr('악보의 마디와 박', 'Score bar and beat', '楽譜の小節と拍')
                  : tr('첫 박부터 4/4로 가정', 'Assuming 4/4 from time zero', '曲頭から4/4と仮定')}{' '}
                {beat ? beat.bar + ' · ' + beat.beat.toFixed(2) + ' / ' + beat.meter : '—'}
              </p>
              <small>
                {tr(
                  '말의 높낮이와 멜로디는 별개입니다. 약박의 강조도 그대로 보존합니다.',
                  'Speech accent is separate from melody. Offbeat emphasis is allowed.',
                  '話し言葉と旋律は別です。弱拍の強調も保持します。',
                )}
              </small>
            </>
          ) : vowel ? (
            <>
              <Trace r={range} lines={[guide?.frames, voice?.frames]} />
              <strong>
                1 × {x.text} · {notes.length} ♪
              </strong>
              <Field
                title={tr('유지 → 전환할 모음', 'Sustain → next vowel', '主母音 → 次の母音')}
                value={desired}
                set={expect}
              />
              <div className="fields">
                <Num
                  title={tr('핵모음 시작', 'Vowel start', '母音開始')}
                  min={x.t}
                  max={turn}
                  value={nucleus}
                  step={0.005}
                  set={start}
                />
                <Num
                  title={tr('모음 전환', 'Vowel change', '母音変化')}
                  min={nucleus}
                  max={last}
                  value={turn}
                  step={0.005}
                  set={move}
                />
                <Num
                  title={tr('마지막 자음', 'Final consonant', '最後の子音')}
                  min={turn}
                  max={end}
                  value={last}
                  step={0.005}
                  set={finish}
                />
              </div>
              <div className="tools">
                {listen(voice ?? guide, [nucleus, turn])}
                {listen(voice ?? guide, [turn, last])}
                {stable && (
                  <button onClick={() => c.browse('E01', stable)}>
                    {title('E01')} · {span(stable)}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <Check
                title={tr('선택어·애드리브', 'Optional ad-lib', '任意語・アドリブ')}
                value={allow}
                set={permit}
              />
              <Check title={tr('응답 파트', 'Response part', '応答パート')} value={response} set={reply} />
              <div className="fields">
                {!allow && !response && (
                  <Num
                    title={tr('최소 횟수', 'Min repeats', '最小回数')}
                    value={min}
                    min={1}
                    max={max}
                    set={minimum}
                  />
                )}
                <Num
                  title={tr('최대 횟수', 'Max repeats', '最大回数')}
                  value={max}
                  min={allow || response ? 1 : Math.max(1, min)}
                  max={32}
                  set={(n) => {
                    maximum(n)
                    minimum(Math.min(n, min))
                  }}
                />
              </div>
              {go('F08')}
            </>
          )}
          {typ || vowel ? (
            <>
              {teacher ? (
                <>
                  <Choose
                    name={tr('낭독·시범', 'Speech / model', '朗読・見本')}
                    value={teacher.id}
                    items={options.map((v) => [v.id, v.title + ' · ' + new Date(v.created).toLocaleString()])}
                    set={(v) => {
                      setModel(v)
                      hear(undefined)
                    }}
                  />
                  <button onClick={() => void audition().catch(s.error)}>▶ A · {teacher.title}</button>
                  {voice && (
                    <button onClick={() => void audition(true).catch(s.error)}>
                      ▶ {tr('시범 → 내 녹음', 'Model → my take', '見本 → 自分の録音')}
                    </button>
                  )}
                  {listening?.id === teacher.id && level && (
                    <p>
                      {listening.sec.toFixed(2)} → {level.sec.toFixed(2)} s ·{' '}
                      {ready
                        ? (level.db - listening.db).toFixed(1) + ' dB'
                        : tr(
                            '자동 게인 설정 확인 전 크기 비교 보류',
                            'Level withheld pending AGC check',
                            'AGC確認まで音量比較は保留',
                          )}
                    </p>
                  )}
                </>
              ) : (
                go('N142')
              )}
            </>
          ) : null}
          <div className="tools">
            {x.locked ? (
              <button
                onClick={() =>
                  void changeCues(
                    p,
                    song.lyrics!.cues.map((v) => (v === x ? { ...v, locked: false } : v)),
                  ).catch(s.error)
                }
              >
                {tr('잠금 해제', 'Unlock', '固定を解除')}
              </button>
            ) : (
              <button
                className="primary"
                disabled={(vowel && !(turn > nucleus && last > turn)) || (!allow && !response && min < 1)}
                onClick={() => void save().catch(s.error)}
              >
                {tr('이 위치에 저장', 'Save here', 'ここに保存')}
              </button>
            )}
          </div>
        </>
      )}
      <Undo p={p} />
    </>
  )
}
function Rapid(p: ToolProps) {
  const { c, song, here, listen, guide, go } = context(p)
  const slots = phraseSlots(song, p.r)
  const last = here.find((e) => e.tag === 'BPM' && e.take && e.take === p.s.current?.id)
  const [width, set] = useState(last?.values?.[2] ?? 1),
    [stage, pick] = useState(last?.value ?? 0)
  const peak = denseMora(
      slots.filter((q) => q.range[0] >= p.r[0] - 0.001),
      width / c.tempo,
    ),
    [busy, wait] = useState(false)
  if (!peak)
    return (
      <>
        <p>
          {tr(
            '모라 시작점을 먼저 확인하세요. 균등 분할 초안은 밀도 계산에서 제외합니다.',
            'Confirm mora onsets first. Draft divisions are excluded.',
            '開始点を確認してください。均等分割案は数えません。',
          )}
        </p>
        {go('N037')}
      </>
    )
  const range: Segment = [peak.range[0], Math.min(p.r[1], song.duration, peak.group.at(-1)!.range[1])]
  const lo = Math.ceil(Math.max(0.5, 0.5 * p.s.baseTempo) * 100 - 1e-6),
    hi = Math.floor(Math.min(1.5, 1.5 * p.s.baseTempo) * 100 + 1e-6)
  const old = here.find((e) => e.tag === 'BPM' && e.value === stage)
  const tempo = Math.max(
    lo / 100,
    Math.min(hi / 100, old?.values?.[0] ?? (stage === 0 ? 0.7 : stage === 1 ? 0.85 : 1)),
  )
  const begin = async () => {
    if (busy) return
    wait(true)
    const s = p.s,
      k = c.tempo / tempo,
      profile = c.profile
    const adjusted: Segment = [range[0] * k, range[1] * k]
    const resume: Segment = [p.r[0] * k, p.r[1] * k]
    const log = {
      tag: 'BPM',
      value: stage,
      values: [tempo, peak.rate / c.tempo, width],
      text: peak.group.map((q) => q.m.kana).join(''),
    }
    try {
      if (Math.abs(c.tempo - tempo) > 0.001) await s.change(tempo / s.baseTempo, s.key)
      if (c.profile !== profile || s.song.uid !== song.uid || Math.abs(c.tempo - tempo) > 0.001) {
        if (c.profile === profile) c.browse(p.id)
        return
      }
      resume[1] = Math.min(s.duration, resume[1])
      adjusted[1] = Math.min(s.duration, adjusted[1])
      record(
        { ...p, r: resume },
        log,
        {
          intent: ['낭독 재현', '리듬만', '따라 부르기'][stage],
          backingLevel: stage === 0 ? 0 : undefined,
          role: stage === 0 ? '낭독' : '수강생',
          silentGuide: stage === 0,
        },
        adjusted,
      )
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <Num
        title={tr('원래 속도 기준 비교 창 (초)', 'Window at original speed (s)', '原速の比較窓（秒）')}
        value={width}
        min={0.5}
        max={5}
        step={0.25}
        set={set}
      />
      <strong>
        {peak.group.map((q) => q.m.kana).join(' · ')}　{peak.rate.toFixed(1)}{' '}
        {tr('모라/초', 'mora/s', 'モーラ/秒')}
      </strong>
      <small>
        {peak.group.some((q) => q.origin === 'plan')
          ? tr('연습용 박자', 'Practice rhythm', '練習の拍')
          : tr('확인한 모라', 'Confirmed morae', '確認済みモーラ')}{' '}
        · {c.tempo.toFixed(2)}×
      </small>
      {listen(guide, range)}
      <div className="tools">
        {['말하기|Speak|話す', '리듬 낭독|Chant|リズム読み', '노래|Sing|歌う'].map((x, i) => (
          <button key={x} aria-pressed={stage === i} onClick={() => pick(i)}>
            {label(x)}
          </button>
        ))}
      </div>
      <Num
        title={tr('이 단계 속도 (%)', 'Speed for this step (%)', 'この段階の速度（%）')}
        min={lo}
        max={hi}
        value={Math.round(tempo * 100)}
        set={(value) => {
          if (value !== Math.round(tempo * 100))
            context(p).add({ tag: 'BPM', value: stage, values: [value / 100], take: undefined })
        }}
      />
      <button
        className="primary"
        disabled={busy || !guide || ((range[1] - range[0]) * c.tempo) / tempo < 0.25}
        onClick={() => void begin().catch(p.s.error)}
      >
        ● {((peak.rate / c.tempo) * tempo).toFixed(1)} {tr('모라/초', 'mora/s', 'モーラ/秒')}
      </button>
      {((range[1] - range[0]) * c.tempo) / tempo < 0.25 && (
        <small>
          {tr(
            '녹음할 구절이 짧습니다. 비교 창을 넓혀 주세요.',
            'Widen the window for a longer recording.',
            '比較窓を広げてください。',
          )}
        </small>
      )}
      {last && (
        <div className="tools">
          {listen(
            c.records.find((x) => x.id === last.take),
            last.range,
            tr('▶ 방금 녹음', '▶ Latest recording', '▶ 直前の録音'),
          )}
          {stage < 2 && (
            <button onClick={() => pick(stage + 1)}>{tr('다음 단계', 'Next step', '次の段階')} →</button>
          )}
          {go('JP')}
        </div>
      )}
      {here
        .filter((e) => e.id !== last?.id && e.tag === 'BPM' && e.take && e.value === stage)
        .slice(0, 8)
        .map((e) => (
          <div key={e.id} className="tools">
            {e.text} · {e.tempo.toFixed(2)}×{' '}
            {listen(
              c.records.find((t) => t.id === e.take),
              e.range,
            )}
          </div>
        ))}
    </>
  )
}
export default function LyricsLab(p: ToolProps) {
  const active = syllables(p).some(({ cue }) => japaneseCue(cue))
  if (p.id === 'N041') return <Contrast {...p} />
  if (!active && !(p.id === 'N037' && syllables(p).length))
    return (
      <>
        {p.s.hasAudio && <JapaneseMaterials p={p} />}
        <p>
          {tr('먼저 연습할 가사를 고르세요.', 'Choose a phrase first.', '練習する歌詞を選んでください。')}
        </p>
        {p.s.song.lyrics?.cues.some(japaneseCue) ? (
          <button onClick={() => p.select([0, p.s.duration])}>
            {tr('곡 전체 가사', 'All lyrics', '歌詞全体')}
          </button>
        ) : (
          <PhraseStarter p={p} />
        )}
        {!p.s.hasAudio && <JapaneseMaterials p={p} />}
      </>
    )
  if (p.id === 'N033' || p.id === 'N142') return <SpeechSteps key={p.id + p.s.song.uid} {...p} />
  if (p.id === 'N034') return <Memory key={p.s.song.uid + p.r.join('/')} {...p} />
  if (p.id === 'N035' || p.id === 'N036') return <Entry key={p.id + p.s.song.uid + p.r.join('/')} {...p} />
  if (p.id === 'N042') return <Rapid {...p} />
  return <Details {...p} />
}
