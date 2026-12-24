import { useEffect, useState } from 'react'
import { SR, type Cue, type Segment, type Track, noteName } from '../../audio/core.ts'
import { recognizeLyrics } from '../../audio/io.ts'
import { read } from '../../history.ts'
import { ui } from '../../i18n/index.ts'
import { linkedNotes } from '../score.ts'
import { passages } from '../notes.ts'
import { excerpt } from '../listening.ts'
import { Field, Num, Check } from '../fields.tsx'
import {
  AddScore,
  context,
  span,
  cut,
  signed,
  History,
  Trace,
  needGuide,
  needVoice,
  type ToolProps,
} from './shared.tsx'
import { record } from './Next.tsx'
import { amend } from './log.ts'
import { label, tr } from './catalog.ts'
import { reading } from '../../audio/kana.ts'
import {
  approvedLines,
  lyricWindows,
  appendWindow,
  memoryText,
  regionCues,
  mergeLine,
  correctReading,
  keepDiction,
  timing,
  wordDifferences,
} from './words.ts'
import { describeReference } from './vowelTiming.ts'
function Pair(p: ToolProps) {
  const { c, logs, add, listen, take, voice } = context(p)
  const [choice, ask] = useState(Math.random() < 0.5 ? 'A' : 'B'),
    [answer, select] = useState(''),
    [comment, write] = useState('')
  const models = ['A', 'B'].map((k) => logs.find((e) => e.tag === k))
  const q = choice === 'A' ? models[0] : models[1]
  return (
    <>
      <p>
        {tr(
          '강사 시범을 열어 A와 B에 하나씩 지정하세요. 같은 음으로 따라 한 뒤 문장으로 연결하세요.',
          'Open teacher demos to assign A and B. Repeat on one pitch, then in a sentence.',
          '講師の見本をA、Bに設定。同じ音でまねて文につなげます。',
        )}
      </p>
      {['A', 'B'].map((k, i) => (
        <div className="tools" key={k}>
          <button
            disabled={!take || !voice || (!c.book.teacher && take.role !== '강사 시범')}
            onClick={() => add({ tag: k })}
          >
            + {k}
          </button>
          {listen(
            c.records.find((t) => t.id === models[i]?.take),
            models[i]?.range,
            '▶ ' + k,
          )}
        </div>
      ))}
      {q && models.every(Boolean) && (
        <>
          <div className="tools">
            {listen(
              c.records.find((t) => t.id === q.take),
              q.range,
              '▶ ?',
            )}
            {['A', 'B'].map((k) => (
              <button
                disabled={!!answer}
                key={k}
                onClick={() => {
                  select(k)
                  add({ tag: '?', text: k + ' → ' + choice, link: q.take })
                }}
              >
                {k}
              </button>
            ))}
            {answer && (
              <button
                onClick={() => {
                  select('')
                  ask(Math.random() < 0.5 ? 'A' : 'B')
                }}
              >
                {choice} ↻
              </button>
            )}
          </div>
          <div className="tools">
            {['♪', '…'].map((tag) => (
              <button
                key={tag}
                onClick={() => record(p, { tag, link: q.take }, { intent: '낭독 재현' }, p.r)}
              >
                ● {tag}
              </button>
            ))}
          </div>
        </>
      )}
      <Field title={tr('강사 의견', 'Teacher comment', '講師メモ')} value={comment} set={write} />
      <button
        disabled={!comment || !c.book.teacher}
        onClick={() => {
          add({ tag: '✎', text: comment })
          write('')
        }}
      >
        + ✎
      </button>
      <History p={p} />
    </>
  )
}
export function Words(p: ToolProps) {
  const { s, id, r } = p,
    { c, voice, take, guide, song, here, add, listen, go } = context(p)
  const lyrics = song.lyrics,
    cues = lyrics?.cues ?? []
  const selected = regionCues(cues, r, song.duration)
  const [fromScore, setFromScore] = useState(true)
  const [stage, set] = useState(0),
    [text, write] = useState(''),
    [pron, edit] = useState(''),
    [picked, choose] = useState<number[]>([]),
    [previous, load] = useState<Track>()
  const [covered, cover] = useState<number>()
  const [boundaries, markEnd] = useState<Record<string, number>>({})
  const [correction, setCorrection] = useState<Record<number, string>>({})
  const [candidate, offer] = useState<Cue[]>(),
    [busy, wait] = useState(false),
    [scope, saveScope] = useState(false),
    [missed, only] = useState(false)
  const old = c.related.find((v) => v.id !== take?.id)
  useEffect(() => {
    let active = true
    if (old && id === 'F04')
      void read(old.id)
        .then((x) => {
          if (active) load(x.student)
        })
        .catch(s.error)
    return () => {
      active = false
    }
  }, [old?.id])
  useEffect(() => {
    offer(undefined)
    cover(undefined)
    markEnd({})
    setCorrection({})
    choose([])
    return () => c.recognizing?.abort()
  }, [r[0], r[1], song, take?.id])
  if (id === 'F06') return <Pair {...p} />
  if (!lyrics || !selected.length) return needGuide()
  const { cue: first, i: index, end } = selected[0]
  const apply = async (next: Cue[]) => {
    const previous = { cues, voice: voice?.diction }
    setCorrection({})
    const nextDiction = keepDiction(cues, next, voice?.diction)
    c.lyricUndo = { source: song.uid, previous }
    await s.updateLyrics({ ...lyrics, cues: next }, nextDiction, true)
  }
  const update = (i: number, patch: Partial<Cue>) =>
    void apply(cues.map((v, k) => (i === k ? { ...v, ...patch } : v))).catch(s.error)
  const recognize = async (track: Track, range: Segment) => {
    if (busy || range[1] <= range[0]) return
    offer(undefined)
    cover(range[0])
    const ac = new AbortController()
    c.recognizing?.abort()
    c.recognizing = ac
    wait(true)
    try {
      let done: Cue[] = []
      for (const window of lyricWindows(cues, range)) {
        const pcm = excerpt(track, window.input)
        if (!pcm) break
        const result = await recognizeLyrics(
          pcm,
          lyrics.language === 'multi' ? 'multi' : 'ja',
          ac.signal,
          () => {},
        )
        if (ac.signal.aborted || song !== s.song) return
        done = appendWindow(done, result.cues, window)
        offer(done)
        cover(window.core[1])
      }
    } catch (e) {
      if (!ac.signal.aborted) s.error(e)
    } finally {
      wait(false)
      if (c.recognizing === ac) c.recognizing = undefined
    }
  }
  if (id === 'F02' || id === 'F08') {
    const detecting = id === 'F08',
      source = detecting ? voice : guide
    if (!source) return detecting ? needVoice() : needGuide()
    const undo = c.lyricUndo
    const range: Segment = [
      Math.max(r[0], source.start),
      Math.min(r[1], source.start + source.samples.length / SR),
    ]
    const start = range[0],
      stop = covered ?? start
    const reviewed = selected.filter((x) => x.cue.t >= start && x.cue.t < stop)
    const merged = mergeLine(cues, [start, stop], candidate ?? []).map((cue, i) =>
      correctReading(cue, correction[i]?.trim() ?? ''),
    )
    const diffs = candidate
      ? wordDifferences(
          reviewed.map((x) => x.cue),
          candidate,
        )
      : []
    return (
      <>
        <p>
          {detecting
            ? tr(
                '사용할 권한이 있는 가사만 대조하세요. 혼합 언어·인식 오류가 있어 차이는 후보로만 남깁니다.',
                'Authorized lyrics only. Mixed-language and recognition errors are possible. Candidates only.',
                '使用許可のある歌詞のみ。認識誤差もあるため候補です。',
              )
            : tr(
                '글자·경계·숨표를 함께 잠급니다. 시각과 주석은 유지합니다.',
                'Lock text, boundaries and breaths. Timing and comments remain.',
                '文字・境界・息継ぎを固定。時刻と注釈は維持。',
              )}
        </p>
        <div className="tools">
          <button
            disabled={range[1] <= range[0]}
            onClick={() => (busy ? c.recognizing?.abort() : void recognize(source, range))}
          >
            {busy
              ? tr('취소', 'Cancel', 'キャンセル')
              : tr('선택한 소절 인식', 'Recognize selection', '区間を認識')}
          </button>
          {!detecting &&
            undo &&
            undo.source === song.uid &&
            undo.applied === cues &&
            undo.take === take?.id && (
              <button
                onClick={() => {
                  c.lyricUndo = undefined
                  void s
                    .updateLyrics(
                      undo.previous.cues.length
                        ? { language: undo.previous.language ?? lyrics.language, cues: undo.previous.cues }
                        : undefined,
                      undo.previous.voice,
                      true,
                      true,
                    )
                    .catch(s.error)
                }}
              >
                ↶ {tr('적용 취소', 'Undo', '元に戻す')}
              </button>
            )}
        </div>
        {range[1] <= start ? (
          <p role="status">
            {tr(
              '이 구간에는 분석할 소리가 없습니다.',
              'No audio in this range.',
              'この区間に対象音声がありません。',
            )}
          </p>
        ) : (
          covered != null && (
            <p role="status">
              {start > r[0] + 0.0001 && tr('이전 미검사 · ', 'Lead-in unreviewed · ', '前半未確認・')}
              {tr('확인한 범위', 'Reviewed', '確認範囲')} {span([start, stop])}{' '}
              {stop + 0.0001 < r[1] && tr('· 이후 미검사', '· remainder unreviewed', '・以降未確認')}
            </p>
          )
        )}
        {detecting ? (
          <>
            {candidate && (
              <p>
                {tr('다른 소리 후보', 'Candidate differences', '相違候補')} {diffs.length} ·{' '}
                {candidate.map((v) => reading(v).kana).join(' ')}
              </p>
            )}
            {candidate &&
              approvedLines(
                reviewed.map((x) => x.cue),
                candidate,
              ).map(({ cue, variant, sung, accepted }) => (
                <div className="tool-line" key={cue.t}>
                  <b>
                    {cue.original || cue.text} · {tr('들은 소리', 'Heard', '認識音')} {sung || '—'}
                  </b>
                  <span>
                    {tr('허용 발음', 'Allowed reading', '許容発音')} {variant || '—'} {accepted ? '✓' : ''}
                  </span>
                </div>
              ))}
            {diffs
              .filter((d) => !here.some((e) => e.tag === '−' && Math.abs(e.range[0] - d.t) < 0.05))
              .map((d, i) => (
                <div className="tools" key={i}>
                  {d.from || '∅'} → {d.to || '∅'} ? {listen(voice, cut([d.t, d.t + 0.35], 0.25))}
                  <button onClick={() => add({ tag: '−', range: [d.t, d.t + 0.3], text: d.to })}>
                    {tr('애드리브 제외', 'Ignore ad-lib', 'アドリブを除外')}
                  </button>
                </div>
              ))}
          </>
        ) : (
          <>
            {selected.map(({ cue, i }) => (
              <div key={i} className="tool-line">
                {!cue.locked && (
                  <Field
                    title={tr('가사 수정', 'Correct lyric', '歌詞を修正') + ' · ' + cue.t.toFixed(2)}
                    value={correction[i] ?? cue.text}
                    set={(text) => setCorrection({ ...correction, [i]: text })}
                  />
                )}
                <Check
                  title={
                    tr('잠금', 'Lock', '固定') +
                    ' · ' +
                    cue.text +
                    ' ' +
                    (cue.breath ?? '') +
                    (candidate ? ' → ' + merged[i].text : '')
                  }
                  value={!!cue.locked}
                  set={(locked) => update(i, { locked })}
                />
              </div>
            ))}
            {(candidate || Object.keys(correction).length > 0) && (
              <>
                <p>{candidate?.map((v) => v.text).join(' ')}</p>
                <button disabled={busy} onClick={() => void apply(merged).catch(s.error)}>
                  {tr('잠기지 않은 글자에 적용', 'Apply unlocked text', '未固定の文字に反映')}
                </button>
              </>
            )}
          </>
        )}
      </>
    )
  }
  if (id === 'F03') {
    return (
      <>
        <div className="tools">
          {[
            '가사|Full|歌詞',
            '빈칸|Blanks|穴埋め',
            '첫 글자|First|頭文字',
            '첫 모라|First mora|最初のモーラ',
            '숨기기|Hide|隠す',
          ].map((v, i) => (
            <button key={i} aria-pressed={stage === i} onClick={() => set(i)}>
              {label(v)}
            </button>
          ))}
        </div>
        <Check title={tr('놓친 줄만', 'Missed only', '間違えた行のみ')} value={missed} set={only} />
        {selected.map(({ cue, i, end }) => {
          const mark = here.find((x) => x.range[0] === cue.t)
          if (missed && !mark) return null
          return (
            <div className="tool-line" key={i}>
              <strong>
                {stage === 3 && !picked.includes(i)
                  ? (reading(cue).m[0]?.kana ?? '') + '…'
                  : memoryText(reading(cue).kana, picked.includes(i) ? 0 : stage, i)}
              </strong>
              <div className="tools">
                {listen(guide, [cue.t, end])}
                <button
                  aria-pressed={picked.includes(i)}
                  onClick={() => {
                    choose(picked.includes(i) ? picked.filter((k) => k !== i) : [...picked, i])
                    if (!mark) add({ range: [cue.t, end], tag: '?' })
                  }}
                >
                  {tr('놓침 · 확인', 'Missed · reveal', '忘れた・確認')}
                </button>
              </div>
            </div>
          )
        })}
      </>
    )
  }
  if (id === 'F05') {
    const word = text || first.original || first.text
    const matches = cues.flatMap((v, i) => ((v.original ?? v.text) === word ? [i] : []))
    const dict = (c.book.entries ?? []).filter(
      (e) => e.tool === 'F05' && e.tag === word && (!e.source || e.source === song.uid),
    )
    return (
      <>
        <Field title={tr('표기', 'Spelling', '表記')} value={word} set={write} />
        <Field title={tr('허용 발음', 'Pronunciation', '発音')} value={pron} set={edit} />
        <Check
          title={tr('이 가수의 모든 곡', 'All my songs', 'この歌手の全曲')}
          value={scope}
          set={saveScope}
        />
        <button
          disabled={!pron}
          onClick={() => add({ tag: word, text: pron, source: scope ? undefined : song.uid })}
        >
          + {pron}
        </button>
        {dict.map((v) => (
          <button key={v.id} onClick={() => edit(v.text)}>
            {v.text}
          </button>
        ))}
        {matches
          .filter((i) => !cues[i].locked)
          .map((i) => (
            <Check
              key={i}
              title={cues[i].t.toFixed(2) + ' · ' + cues[i].text + ' → ' + pron}
              value={picked.includes(i)}
              set={(v) => choose(v ? [...picked, i] : picked.filter((k) => k !== i))}
            />
          ))}
        <button
          disabled={!picked.length || !pron}
          onClick={() =>
            void apply(
              cues.map((v, i) =>
                matches.includes(i) && picked.includes(i) && !v.locked ? { ...v, allowed: pron.trim() } : v,
              ),
            ).catch(s.error)
          }
        >
          {tr('체크한 곳에만 적용', 'Apply selected', '選択箇所に反映')}
        </button>
      </>
    )
  }
  if (id === 'F07') {
    const syllable: Segment = [Math.max(first.t, r[0]), Math.min(end, r[1])]
    const sheet = song.sheet
    const scored =
      sheet &&
      linkedNotes(sheet, c.tempo, c.key)()
        .filter((x) => x.end > syllable[0] && x.start < syllable[1])
        .map((x) => ({
          start: Math.max(syllable[0], x.start),
          end: Math.min(syllable[1], x.end),
          pitch: x.note,
        }))
    const a4 = take?.conditions?.a4 ?? s.prefs.a4
    const detected = passages(guide?.frames ?? [], syllable).map((n) => ({
      ...n,
      pitch: n.pitch + 12 * Math.log2(440 / a4),
    }))
    const notes = fromScore && scored ? scored : detected
    return (
      <>
        <AddScore />
        {sheet && (
          <div className="tools">
            <button aria-pressed={fromScore} onClick={() => setFromScore(true)}>
              {tr('악보 음표', 'Score notes', '楽譜の音符')} · {sheet.parts[sheet.selected].name}
            </button>
            {guide && (
              <button aria-pressed={!fromScore} onClick={() => setFromScore(false)}>
                {tr('가이드에서 찾은 음', 'Notes from guide', 'ガイドの検出音')}
              </button>
            )}
          </div>
        )}
        <small>
          {span(syllable)}
          {voice && ' · ' + tr('가는 선은 내 녹음', 'Thin line is your take', '細い線は自分の録音')}
        </small>
        <Trace
          lines={[fromScore && scored ? undefined : guide?.frames, voice?.frames]}
          r={syllable}
          marks={fromScore ? scored : undefined}
          a4={a4}
        />
        {!notes.length && (
          <div className="tools">
            <small>
              {tr(
                '이 글자에 겹치는 음이 없습니다. 구간이나 악보 시작점을 확인하세요.',
                'No notes overlap this syllable. Check the phrase or score offset.',
                'この文字に重なる音がありません。区間か譜面の開始位置を確認してください。',
              )}
            </small>
            {sheet && go('N096')}
          </div>
        )}
        <strong>
          {first.text} ━ {notes.map((g) => noteName(g.pitch)).join(' → ')}
        </strong>
        <div className="fields">
          <Num
            title={ui('모음')}
            value={first.vowel ?? first.t}
            min={first.t}
            max={first.coda ?? end}
            step={0.01}
            set={(vowel) => !first.locked && update(index, { vowel })}
          />
          <Num
            title={tr('っ·ん 시작', 'Closure or nasal onset', '促音・撥音開始')}
            value={first.coda ?? end}
            min={first.vowel ?? first.t}
            max={end}
            step={0.01}
            set={(coda) => !first.locked && update(index, { coda })}
          />
        </div>
        <button
          disabled={first.locked || !notes.length}
          onClick={() => update(index, { melisma: notes.map((x) => x.start) })}
        >
          {tr('이 음들을 한 글자로 묶기', 'Link notes to syllable', '一文字に音を結ぶ')}
        </button>
        {first.melisma?.map((t) => (
          <button key={t} onClick={() => s.seek(t)}>
            {first.text} · {t.toFixed(2)}s
          </button>
        ))}
      </>
    )
  }
  if (!voice) return needVoice()
  const pair: Segment = [first.t, cues[index + 2]?.t ?? song.duration]
  return (
    <>
      <button onClick={() => void s.diction(true)}>{ui('내 녹음 발음 자동 정렬')}</button>
      {(id === 'F01' ? regionCues(cues, pair, song.duration) : selected).map(({ cue, i, end }) => {
        const word = voice.diction?.[i],
          units = reading(cue).m
        const parts = word?.parts?.flatMap((v, j) => (v ? [j] : [])) ?? []
        return (
          <div key={i} className="tool-line">
            <b>
              {cue.original ?? cue.text} · {cue.allowed ?? reading(cue).kana}
            </b>
            {(parts.length ? parts : [0]).map((part) => {
              const key = i + '-' + part
              const m = word?.parts?.[part] ?? word
              const entry = c.book.entries?.find(
                (e) =>
                  (e.tool === 'F01' || e.tool === 'F04') &&
                  e.source === song.uid &&
                  e.take === take?.id &&
                  e.tag === 'っ・ん' &&
                  e.range[0] === m?.coda,
              )
              const d = timing(
                voice,
                cues,
                i,
                !!take?.conditions?.checked && !take.conditions.freeTime,
                entry?.range[1],
                part,
              )
              const a =
                previous &&
                timing(
                  previous,
                  cues,
                  i,
                  !!old?.conditions?.checked && !old.conditions.freeTime,
                  undefined,
                  part,
                )
              const endAt = boundaries[key] ?? entry?.range[1],
                max = Math.min(d?.next ?? end, song.duration)
              const start = d?.coda
              const label = units[part]?.kana ?? ''
              const name =
                label +
                (start != null && ['stop', 'nasal'].includes(units[part + 1]?.kind)
                  ? units[part + 1].kana
                  : '')
              return (
                <div key={key} className="jp-phase">
                  {!!parts.length && (
                    <b lang="ja">
                      {name}　{m?.phones ?? '—'}
                    </b>
                  )}
                  <span>
                    {ui('첫 자음')} {d?.onset?.toFixed(3) ?? '—'}　{ui('모음')} {d?.vowel?.toFixed(3) ?? '—'}
                  </span>
                  {(start != null || !parts.length) && (
                    <span>
                      {tr(
                        'っ·ん 시작 → 다음 모음',
                        'Closure or nasal to next vowel',
                        '促音・撥音開始 → 次の母音',
                      )}{' '}
                      {d?.length ?? '—'} ms
                    </span>
                  )}
                  {start != null && start < max && (
                    <details>
                      <summary>
                        {tr('직접 확인한 길이', 'Marked duration', '手動で確認した長さ')}{' '}
                        {d?.duration != null ? d.duration + ' ms' : '—'}
                      </summary>
                      <Num
                        title={tr('끝 시각 (초)', 'End (s)', '終了（秒）')}
                        value={endAt ?? start}
                        min={start}
                        max={max}
                        step={0.005}
                        set={(x) => markEnd({ ...boundaries, [key]: x })}
                      />
                      <div className="tools">
                        {endAt != null && endAt > start && endAt <= max && listen(voice, [start, endAt])}
                        <button
                          disabled={!take || endAt == null || endAt <= start || endAt > max}
                          onClick={() => {
                            if (endAt == null) return
                            const data = {
                              tag: 'っ・ん',
                              range: [start, endAt] as Segment,
                              text: cue.text,
                              values: [i, part],
                            }
                            if (entry) amend(p.s, entry, data)
                            else add(data)
                          }}
                        >
                          {tr('끝 확인', 'Confirm end', '終端を確認')}
                        </button>
                        {entry && (
                          <button
                            onClick={() => {
                              amend(p.s, entry)
                              const b = { ...boundaries }
                              delete b[key]
                              markEnd(b)
                            }}
                          >
                            {tr('끝 시각 지우기', 'Remove end mark', '終端を消去')}
                          </button>
                        )}
                      </div>
                    </details>
                  )}
                  {d?.reference && d.delta != null && (
                    <small>
                      {describeReference(d.reference)} ·{' '}
                      {tr('− 빠름 / + 늦음', '− early / + late', '− 早い / + 遅い')}
                    </small>
                  )}
                  <strong>
                    {signed(a?.delta, ' ms')} → {signed(d?.delta, ' ms')}
                  </strong>
                </div>
              )
            })}
            <div className="tools">
              {listen(voice, cut([cue.t, end]))}
              {listen(previous, cut([cue.t, end]), 'A · ' + cue.text + ' ' + cue.t)}
            </div>
          </div>
        )
      })}
      {id === 'F01' && (
        <>
          <Field title={tr('강사 표시', 'Teacher note', '講師メモ')} value={text} set={write} />
          <div className="tools">
            {['낭독|Read|朗読', '리듬|Rhythm|リズム', '가창|Sing|歌'].map((t, i) => (
              <button key={i} onClick={() => add({ range: pair, text, tag: label(t), value: i })}>
                + {label(t)}
              </button>
            ))}
            <button
              onClick={() =>
                p.player.play(
                  span(pair),
                  here
                    .flatMap((e) => {
                      const t = c.records.find((y) => y.id === e.take)
                      return t && e.range[0] === pair[0] ? [t] : []
                    })
                    .slice(0, 3),
                  pair,
                )
              }
            >
              ▶ {span(pair)}
            </button>
          </div>
          <History p={p} rows={here} />
        </>
      )}
    </>
  )
}
