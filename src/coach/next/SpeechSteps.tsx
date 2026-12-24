import { Command } from '../../Command.tsx'
import { useEffect, useState } from 'react'
import { noteName, SR, type Segment } from '../../audio/core.ts'
import { adjustBacking } from '../../audio/io.ts'
import { read } from '../../history.ts'
import { reading } from '../../audio/kana.ts'
import { Field, Num, Check } from '../fields.tsx'
import { record } from '../tools/Next.tsx'
import { excerpt } from '../listening.ts'
import { label, tr } from '../tools/catalog.ts'
import { regionCues, timing } from '../tools/words.ts'
import { vowelDifference } from '../tools/vowelTiming.ts'
import { daysAfter, amend, type LogItem } from '../tools/log.ts'
import { Choose, span, context, needVoice, type ToolProps } from '../tools/shared.tsx'
import { joinAudio } from '../tools/audio.ts'
import {
  contrastPool,
  randomContrast,
  heardWord,
  replaceMora,
  balancedPitch,
  oneTone,
  substitution,
  clipLevel,
  clipSeconds,
} from './speech.ts'
const names = ['말하기|Speak|話す', '한 음에 얹기|One pitch|単音', '원래 선율|Original melody|原曲の旋律']
type SpeechDraft = {
  at: number
  root: number
  alt: string
  gear: string
  change: boolean
  only: boolean
  part: number
  range: Segment
  branch?: string
  stage?: number
}
export function SpeechSteps(p: ToolProps) {
  const { s, r, id } = p,
    { c, song, logs, listen, guide, voice } = context(p)
  const cues = song.lyrics!.cues,
    rows = regionCues(cues, r, song.duration)
  const logged = logs.find((e) => e.take && e.take === s.current?.id && e.link)
  const parent = logged?.link ?? song.uid!
  const branch = song.uid !== parent
  const key = id + '/' + parent
  const draft = c.drafts.get(key)
  const init: SpeechDraft | undefined = draft ? JSON.parse(draft) : undefined
  const [at, choose] = useState(branch ? Number(logged?.data) : (init?.at ?? rows[0].i))
  const [root, move] = useState(init?.root ?? 60),
    [alt, edit] = useState(init?.alt ?? ''),
    [gear, setGear] = useState(init?.gear ?? ''),
    [part, choosePart] = useState(init?.part ?? -1)
  const [change, set] = useState(init?.change ?? id === 'N033'),
    [only, limit] = useState(init?.only ?? false)
  const [table, list] = useState<{ id: string; result: string; target: string }[]>([])
  const row = rows.find((x) => x.i === at) ?? rows[0],
    word = row.cue
  const sourceIndex = branch ? logged?.values?.[0] : row.i
  const spelling = reading(word),
    original = spelling.kana
  const piece = part >= 0 && part < spelling.m.length ? part : -1
  const text = change && !branch ? replaceMora(word, piece, alt) : original
  const variant = substitution(word, text)
  const history = logs
    .filter(
      (e) =>
        e.link === parent &&
        e.take &&
        e.value != null &&
        e.values?.[0] === sourceIndex &&
        c.records.some((x) => x.id === e.take),
    )
    .slice(0, 18)
  const target: Segment = only ? [word.t, row.end] : [r[0], Math.min(r[1], r[0] + 45)]
  const played = history.filter(
    (e) => e.text === text + (gear ? ' · ' + gear : '') && (e.value !== 1 || e.values?.[1] === root),
  )
  const listTitle = tr('말하기 → 한 음 → 선율', 'Speech → single pitch → melody', '話す → 単音 → 旋律')
  const expected = [0, 1, 2].find((n) => !played.some((e) => e.value === n))
  const start = (stage: number) => {
    if (branch || s.liveOn || s.stage || s.waiting) return
    const replacement = change && text !== original && variant
    const copy = cues.map((x, i) => (replacement && i === row.i ? replacement : x))
    const settings: SpeechDraft = { at: row.i, root, alt, gear, change, only, part: piece, range: r, stage }
    const tempo = c.tempo,
      pitch = c.key,
      bed = c.backingKey,
      offset = s.offset
    let span = target
    if (!only && (word.t >= target[1] || row.end <= target[0]))
      return s.notify(
        tr(
          '선택한 단어부터 45초 이내로 구간을 좁혀 주세요.',
          'Select up to 45 s around the target.',
          '単語を含む45秒以内に絞ってください。',
        ),
      )
    if (stage === 1) {
      const drill = oneTone(song, target, root, s.prefs.a4, copy)
      if (!drill) return
      c.practice(drill, s.prefs.bpm, true)
      span = [0, drill.duration]
    } else if (replacement) {
      c.practice(
        { ...song, uid: crypto.randomUUID(), student: undefined, lyrics: { language: 'ja', cues: copy } },
        s.prefs.bpm,
        true,
      )
      s.baseTempo = tempo
      s.baseKey = pitch
      s.baseBackingKey = bed
      s.offset = offset
    }
    if (s.song.uid !== parent) settings.branch = s.song.uid
    c.drafts.set(key, JSON.stringify(settings))
    record(
      p,
      {
        tag: names[stage].split('|')[0],
        text: text + (gear ? ' · ' + gear : ''),
        link: parent,
        value: stage,
        values: [row.i, root, word.t, target[0], change ? piece : -1, tempo, pitch],
        data: String(stage === 1 ? rows.filter((x) => x.i < row.i && x.end > target[0]).length : row.i),
      },
      {
        role: stage === 0 ? '낭독' : '수강생',
        intent: stage === 0 ? '낭독 재현' : '따라 부르기',
        instruction: gear || undefined,
        silentGuide: stage === 0,
        backingLevel: stage === 0 ? 0 : undefined,
      },
      span,
    )
  }
  const compare = async () => {
    const result: typeof table = []
    const profile = c.profile
    for (const e of history) {
      const row = c.records.find((x) => x.id === e.take)
      if (!row || c.profile !== profile || c.tool !== p.id || s.song !== song) return
      const g = await read(row.id),
        i = Number(e.data)
      const x = g.lyrics?.cues[i]
      if (!x || !g.student) continue
      const part = Math.max(0, e.values?.[4] ?? 0)
      const value = timing(
        g.student,
        g.lyrics!.cues,
        i,
        !!row.conditions?.checked && !row.conditions.freeTime,
        undefined,
        part,
      )
      result.push({
        id: e.id,
        result: vowelDifference(value?.reference, value?.delta),
        target: reading(x).m[part]?.kana ?? reading(x).kana,
      })
    }
    if (c.profile === profile && p.id === c.tool) list(result)
  }
  const chain = [0, 1, 2].map((n) => played.find((e) => e.value === n))
  const sequence = async () => {
    const clips: Float32Array[] = []
    const profile = c.profile
    for (const e of chain) {
      if (!e?.take || profile !== c.profile || !c.records.some((t) => t.id === e.take)) return
      const g = await read(e.take)
      const track = g?.student
      const v = track && excerpt(track, e.range)
      if (!v?.length) return
      clips.push(v)
    }
    if (c.profile === profile && c.tool === id && song === s.song)
      p.player.play(listTitle, [joinAudio(clips, 0.25)], r)
  }
  return (
    <>
      {branch ? (
        <div className="next-match">
          <strong>
            {label(names[logged?.value ?? 0])} · {logged?.text}
          </strong>
          {listen(voice, logged?.range ?? r, tr('▶ 단계 녹음', '▶ Stage recording', '▶ 段階の録音'))}
          {c.before && init?.branch === song.uid ? (
            <button
              className="primary"
              onClick={() => {
                p.player.stop()
                c.before?.()
                c.browse(id, init?.range)
              }}
            >
              {tr('원래 소절로 돌아가서 다음 단계', 'Return to phrase for next step', '元のフレーズで次へ')}
            </button>
          ) : (
            <small>
              {tr(
                '이전 곡이나 원본을 열어 이어가세요.',
                'Open the original to continue.',
                '元の曲を開いて続けてください。',
              )}
            </small>
          )}
        </div>
      ) : (
        <>
          <Choose
            name={tr('비교할 소리', 'Target sound', '比較する音')}
            value={String(row.i)}
            items={rows.map((x) => [String(x.i), x.cue.t.toFixed(2) + ' · ' + reading(x.cue).kana])}
            set={(i) => {
              choose(+i)
              choosePart(-1)
              list([])
              edit('')
            }}
          />
          <Check title={tr('이 단어만 연습', 'Just this word', 'この単語のみ')} value={only} set={limit} />
          <Check
            title={tr('모라를 바꿔 부르기', 'Change the morae', 'モーラを変える')}
            value={change}
            set={set}
          />
          {change && (
            <>
              <Choose
                name={tr('바꿔 볼 위치', 'Mora to change', '変更位置')}
                value={String(piece)}
                items={[
                  ['-1', tr('단어 전체', 'Whole word', '単語全体')],
                  ...spelling.m.map((m, i): [string, string] => [String(i), i + 1 + ' · ' + m.kana]),
                ]}
                set={(v) => {
                  choosePart(+v)
                  edit('')
                  list([])
                }}
              />
              <Field title={tr('비교할 가나', 'Alternate kana', '比較する仮名')} value={alt} set={edit} />
              <div className="tools">
                {(piece >= 0 ? ['っ', 'ん', 'ー', 'きゃ', 'き', 'や'] : [word.allowed])
                  .filter(Boolean)
                  .map((v, i) => (
                    <button key={i} onClick={() => edit(v!)}>
                      {v}
                    </button>
                  ))}
                {alt && (
                  <button onClick={() => edit('')}>{tr('원래 발음', 'Original reading', '元の読み')}</button>
                )}
              </div>
              {alt && !variant && (
                <small role="alert">
                  {tr(
                    '읽을 수 있는 가나로 입력하세요.',
                    'Use kana for the new sound.',
                    '仮名で入力してください。',
                  )}
                </small>
              )}
              <strong>
                {original} → {text}
              </strong>
              <small>
                {tr(
                  '원곡과 허용 발음은 유지합니다. 바꾼 소리는 별도 연습본에만 남습니다.',
                  'The original and its allowed readings stay intact. Changes are for a practice copy only.',
                  '原曲と許容発音を維持。変更は練習用の複製のみです。',
                )}
              </small>
            </>
          )}
          <div className="fields">
            <Num
              title={tr('한 음', 'One pitch', '単音') + ' · ' + noteName(root)}
              min={36}
              max={84}
              value={root}
              set={move}
            />
            <Field
              title={tr('착용·도구 (선택)', 'Equipment (optional)', '装着・道具（任意）')}
              value={gear}
              set={setGear}
            />
          </div>
          {listen(guide, target, '▶ ' + span(target))}
          <div className="tools">
            {names.map((x, i) => (
              <button
                key={x}
                className={expected === i ? 'primary' : ''}
                aria-label={'● ' + label(x)}
                disabled={branch || (i === 2 && !guide) || !!(change && alt && !variant)}
                onClick={() => start(i)}
              >
                {played.some((e) => e.value === i) ? '✓ ' : '● '} {label(x)}
              </button>
            ))}
          </div>
        </>
      )}
      {chain.every(Boolean) && <button onClick={() => void sequence().catch(s.error)}>▶ {listTitle}</button>}
      <p>
        {tr(
          '말하기는 음정을 채점하지 않습니다. 모음 차이는 발음 정렬과 지연 확인 뒤 표시됩니다.',
          'Speech is unscored. Vowel differences require alignment and checked latency.',
          '話し声は採点しません。母音差は発音と遅延の確認後に表示。',
        )}
      </p>
      <div className="tools">
        {voice && (
          <button onClick={() => void s.diction(true)}>
            {tr('이 녹음 발음 정렬', 'Align this take', 'この録音を整列')}
          </button>
        )}
        {history.length > 0 && (
          <button onClick={() => void compare().catch(s.error)}>
            {tr('단계별 모음 진입 비교', 'Compare vowel entries', '段階別の母音比較')}
          </button>
        )}
      </div>
      {history.map((e) => {
        const t = c.records.find((x) => x.id === e.take)
        const v = table.find((x) => x.id === e.id)
        return (
          <div key={e.id} className="tool-line">
            <b>
              {label(names[e.value!] ?? names[0])} · {e.text}{' '}
              {e.value === 1 ? noteName(e.values?.[1] ?? 60) : ''}
            </b>
            {v && (
              <span>
                {v.target} · {v.result}
              </span>
            )}
            <div className="tools">
              {listen(
                t,
                e.range,
                '▶ ' + label(names[e.value!] ?? names[0]) + ' · ' + new Date(e.at).toLocaleTimeString(),
              )}
              {t && !branch && (
                <Command
                  onClick={() => void s.recall(t).then(() => c.browse(id, e.range))}
                  symbol="open"
                  label={tr('열기', 'Open', '開く')}
                />
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}
export function Contrast(p: ToolProps) {
  const { c, logs, take, voice, add, listen } = context(p)
  const [key, choose] = useState('A'),
    [text, edit] = useState(''),
    [person, set] = useState(''),
    [sound, write] = useState('')
  const [quiz, show] = useState<{ item: LogItem; clip: Float32Array; shift: number }>()
  const [answer, submit] = useState(''),
    [guess, respond] = useState(''),
    [busy, wait] = useState(false)
  const [review, due] = useState(false)
  const models = logs.filter(
    (e) => ['A', 'B'].includes(e.tag) && e.take && c.records.some((t) => t.id === e.take),
  )

  const [selected, setSelected] = useState<Record<string, string>>({})
  const labels = (k: string) => [...new Set(models.flatMap((x) => (x.tag === k && x.data ? [x.data] : [])))]
  const choice = (k: string) => labels(k).find((v) => v === selected[k]) ?? labels(k)[0] ?? ''
  const pair = { A: choice('A'), B: choice('B') }
  const subset = models.filter((e) => e.data === pair[e.tag as 'A' | 'B'])
  const { pool, attempts: tests } = contrastPool(
    subset,
    logs.filter((e) => e.tag === '?'),
    review,
  )
  const start = voice?.start ?? 0,
    end = voice ? voice.start + voice.samples.length / SR : p.s.duration
  const covered = p.r[0] >= start - 0.002 && p.r[1] <= end + 0.002
  const duplicate = models.some((e) => e.take === take?.id && e.range[0] === p.r[0] && e.range[1] === p.r[1])
  const ambiguous = !!pair.A && heardWord(pair.A) === heardWord(pair.B)
  const [heard, markHeard] = useState(false)
  const reset = () => {
    show(undefined)
    respond('')
    submit('')
    markHeard(false)
    p.player.stop()
  }
  const signal = useState(() => new AbortController())[0]
  useEffect(() => () => signal.abort(), [signal])
  const draw = async () => {
    if (!pool.length || busy) return
    wait(true)
    reset()
    try {
      const item = randomContrast(pool, tests[0])
      if (!item || !c.records.some((x) => x.id === item.take)) return
      const t = (await read(item.take!)).student,
        clip = t && excerpt(t, item.range)
      if (!clip?.length || signal.signal.aborted) return
      const lengths = pool.map((e) => e.range[1] - e.range[0]).sort((a, b) => a - b)
      const duration = lengths[Math.floor(lengths.length / 2)]
      const shift = balancedPitch(Math.random(), tests.length)
      const adjusted = (
        await adjustBacking(clip, clipSeconds(clip) / duration, shift, signal.signal, () => {})
      ).backing
      const fitted = new Float32Array(Math.round(SR * duration))
      fitted.set(adjusted.subarray(0, fitted.length))
      const audio = clipLevel(fitted)
      if (!audio)
        return p.s.notify(
          tr('발성이 있는 예시를 추가하세요.', 'Add voiced examples.', '発声のある見本を追加してください。'),
        )
      if (!signal.signal.aborted) show({ item, clip: audio, shift })
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <p>
        {tr(
          '어려운 소리 두 가지를 A와 B로 정하세요. 다른 화자와 단어를 더하면 높이·길이·음량을 조절해 섞습니다.',
          'Assign two sounds to A and B. Add speakers and words. Trials vary pitch and match duration and level.',
          '苦手な二音をAとBに設定。複数話者・単語を追加。高さを変え、長さと音量を合わせます。',
        )}
      </p>
      {!quiz && (
        <div className="tools">
          {['A', 'B'].map((t) => (
            <button
              key={t}
              disabled={busy}
              aria-pressed={t === key}
              onClick={() => {
                choose(t)
                write(choice(t))
              }}
            >
              {t} · {models.filter((x) => x.tag === t).length}
            </button>
          ))}
        </div>
      )}
      {!quiz && (
        <>
          {voice && take && (
            <>
              <div className="fields">
                <Num
                  title={tr('예시 시작 (초)', 'Example start (s)', '見本の開始（秒）')}
                  value={p.r[0]}
                  min={start}
                  max={p.r[1] - 0.1}
                  step={0.01}
                  set={(v) => p.select([v, p.r[1]])}
                />
                <Num
                  title={tr('예시 끝 (초)', 'Example end (s)', '見本の終了（秒）')}
                  value={p.r[1]}
                  min={p.r[0] + 0.1}
                  max={end}
                  step={0.01}
                  set={(v) => p.select([p.r[0], v])}
                />
              </div>
              <div className="tools">
                {listen(voice, p.r, tr('▶ 예시 듣기', '▶ Preview example', '▶ 見本を試聴'))}
                {(!covered || p.r[1] - p.r[0] > 8) && (
                  <button onClick={() => p.select([start, Math.min(start + 8, end)])}>
                    {tr('녹음 구간에 맞추기', 'Fit to recording', '録音に合わせる')}
                  </button>
                )}
              </div>
            </>
          )}
          <div className="fields">
            <Field title={tr('소리', 'Sound', '音')} value={sound} set={write} />
            <Field title={tr('단어', 'Word', '単語')} value={text} set={edit} />
            <Field title={tr('화자 별명', 'Speaker alias', '話者記号')} value={person} set={set} />
          </div>
          {take && voice ? (
            <button
              disabled={
                busy ||
                !covered ||
                duplicate ||
                !text.trim() ||
                !sound.trim() ||
                p.r[1] - p.r[0] > 8 ||
                p.r[1] - p.r[0] < 0.1
              }
              onClick={() => {
                if (add({ tag: key, text: text.trim(), author: person.trim(), data: sound.trim() })) {
                  setSelected({ ...selected, [key]: sound.trim() })
                  edit('')
                }
              }}
            >
              + {key} · {tr('최대 8초', 'up to 8 s', '最大8秒')}
            </button>
          ) : (
            needVoice()
          )}
          <button onClick={() => c.requestMaterial(p.id, p.r, 'records')}>
            {tr('다른 예시 고르기', 'More examples', '別の例を選択')}
          </button>
          {duplicate && (
            <small>
              {tr(
                '이 구간은 추가했습니다. 다른 구간이나 녹음을 고르세요.',
                'Already added. Select a different range or take.',
                '追加済みです。別の区間か録音を選択してください。',
              )}
            </small>
          )}
        </>
      )}
      <div className="fields">
        {['A', 'B'].map((k) =>
          labels(k).length > 1 && !quiz ? (
            <Choose
              key={k}
              name={k}
              value={choice(k)}
              items={labels(k).map((v) => [v, v])}
              set={(v) => setSelected({ ...selected, [k]: v })}
            />
          ) : (
            <strong key={k}>
              {k} · {choice(k) || '—'}
            </strong>
          ),
        )}
      </div>
      {ambiguous && (
        <small>
          {tr(
            '서로 다른 두 소리를 고르세요.',
            'Choose two distinct sounds.',
            '異なる二音を選択してください。',
          )}
        </small>
      )}
      <Check
        disabled={busy}
        title={tr(
          '다음 날 · 놓친 소리를 새 단어로',
          'Next day · missed sounds in new words',
          '翌日・別の単語で復習',
        )}
        value={review}
        set={(v) => {
          reset()
          due(v)
        }}
      />
      {!pool.length && (
        <small>
          {tr(
            '다른 단어를 추가하거나 복습일을 확인하세요.',
            'Add another word or check review date.',
            '別の単語を追加するか復習日を確認。',
          )}
        </small>
      )}
      <button
        disabled={busy || ambiguous || !pool.length}
        onClick={() =>
          void draw().catch((e) => {
            if (!signal.signal.aborted) p.s.error(e)
          })
        }
      >
        {tr('문제 섞기', 'Draw trial', '出題')}
      </button>
      {quiz && (
        <>
          <button
            onClick={() => {
              p.player.play('▶ ?', [quiz.clip], p.r)
              markHeard(true)
            }}
          >
            ▶ ?
          </button>
          <button onClick={reset}>{tr('예시 편집', 'Edit examples', '見本の編集')}</button>
          {!guess && (
            <Field title={tr('들은 단어', 'Word heard', '聞いた単語')} value={answer} set={submit} />
          )}
          <div className="tools">
            {['A', 'B'].map((k) => (
              <button
                key={k}
                disabled={!!guess || !heard}
                onClick={() => {
                  const correct = k === quiz.item.tag
                  if (
                    add({
                      tag: '?',
                      link: quiz.item.id,
                      done: correct,
                      due: correct ? undefined : daysAfter(Date.now(), 1),
                      take: undefined,
                      value: heardWord(answer)
                        ? Number(heardWord(answer) === heardWord(quiz.item.text))
                        : undefined,
                      values: [quiz.shift],
                      text: answer,
                    })
                  )
                    respond(k)
                }}
              >
                {k}
              </button>
            ))}
          </div>
          {guess && (
            <p>
              {guess} → {quiz.item.tag} · {quiz.item.data} · {quiz.item.text} · {quiz.item.author} ·{' '}
              {quiz.shift} st
            </p>
          )}
        </>
      )}
      {tests.length > 0 && (
        <small>
          {tr('소리', 'Sound', '音')} {tests.filter((e) => e.done).length}/{tests.length} ·{' '}
          {tr('단어', 'Word', '単語')} {tests.filter((e) => e.value).length}/
          {tests.filter((e) => e.value != null).length}
        </small>
      )}
      {!quiz &&
        models.map((m) => (
          <div className="tools" key={m.id}>
            {m.tag} · {m.text} {m.author}
            {listen(
              c.records.find((t) => t.id === m.take),
              m.range,
            )}
            <button onClick={() => amend(p.s, m)}>{tr('빼기', 'Remove', '外す')}</button>
          </div>
        ))}
    </>
  )
}
