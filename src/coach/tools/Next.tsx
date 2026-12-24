import { NoteCount } from './Count.tsx'
import { useEffect, useMemo, useState } from 'react'
import { clamp, noteName, type Segment, type Song } from '../../audio/core.ts'
import { read, type Summary } from '../../history.ts'
import { songGuide, songList } from '../../library.ts'
import { Field, Num, Check } from '../fields.tsx'
import { sameTake } from '../book.ts'
import { taskCriteria } from '../criteria.ts'
import { passages } from '../performance.ts'
import { piano } from '../piano.ts'
import { single, type RunOptions } from '../session.ts'
import {
  context,
  Trace,
  span,
  cut,
  signed,
  date,
  needGuide,
  needVoice,
  History,
  type ToolProps,
} from './shared.tsx'
import { amend, day, daysAfter, recallDate, type Details } from './log.ts'
import { evidenceFor, recurrence, relatedPhrase } from './progress.ts'
import { label, tr } from './catalog.ts'
export function record(p: ToolProps, details: Details = {}, opts: Partial<RunOptions> = {}, range?: Segment) {
  const { s, id, player } = p
  player.stop()
  if (range && !s.free) s.setLoop(range, true)
  s.coach.start({
    ...single,
    log: {
      tool: id,
      details,
      returnTo: id,
      resume: range && p.r[1] > p.r[0] && range[0] >= p.r[0] && range[1] <= p.r[1] ? [...p.r] : undefined,
    },
    ...opts,
  })
}
export function useTakes(p: ToolProps, all: boolean | 'song' = false) {
  const { s } = p,
    { c, take } = context(p)
  const [items, set] = useState<{ song: Song; take: Summary }[]>([])
  useEffect(() => {
    let cancel = false
    set([])
    const records = c.records.filter((n) =>
      all === 'song' ? n.source === s.song.uid : all || (take && sameTake(take, n)),
    )
    const run = async () => {
      const out: typeof items = []
      for (const n of records) {
        if (cancel) return
        const song = await read(n.id)
        if (song?.student) {
          // Only the pitch and level trajectories are used for grouped statistics.
          const slim = (t: typeof song.student) => ({
            start: t.start,
            frames: t.frames,
            samples: new Float32Array(),
          })
          out.push({
            song: {
              uid: song.uid,
              kind: song.kind,
              name: song.name,
              duration: song.duration,
              lyrics: song.lyrics,
              guide: song.guide && slim(song.guide),
              student: slim(song.student),
            },
            take: n,
          })
        }
      }
      if (!cancel) set(out)
    }
    void run().catch(s.error)
    return () => {
      cancel = true
    }
  }, [take?.id, s.song.uid, s.records, all])
  return items
}
function Recurring(p: ToolProps) {
  const { take, listen, voice } = context(p),
    items = useTakes(p)
  if (!take) return needVoice()
  const rows = recurrence(take, items, p.r)
  return (
    <>
      <p>
        {tr(
          '같은 조건에서 허용 폭을 넘은 횟수 / 확인한 횟수 · 중앙값',
          'Outside tolerance / verified · median',
          '許容幅外 / 確認数・中央値',
        )}
      </p>
      {!rows.length && (
        <p>{tr('비교 가능한 음표가 없습니다.', 'No comparable notes.', '比較できる音がありません。')}</p>
      )}
      {rows.map(({ range, label: word, ct, ms, counts, pitch, onset, duration, length }) => (
        <div className="tool-line" key={range[0]}>
          <strong>
            {word} {!!pitch.length && <> · {signed(ct, ' ct')}</>}
            {!!onset.length && <> · {signed(ms, ' ms')}</>}
          </strong>
          <span>
            {!!pitch.length && (
              <>
                ↓ {counts[0]}/{pitch.length}　↑ {counts[1]}/{pitch.length}　
              </>
            )}
            {!!onset.length && (
              <>
                ← {counts[2]}/{onset.length}　→ {counts[3]}/{onset.length}
              </>
            )}
          </span>
          {!!duration.length && (
            <small>
              {tr('길이', 'Length', '長さ')} {signed(length, ' ms')} · {tr('짧음', 'Short', '短い')}{' '}
              {counts[4]}/{duration.length}　{tr('김', 'Long', '長い')} {counts[5]}/{duration.length}
            </small>
          )}
          {listen(voice, cut(range))}
        </div>
      ))}
    </>
  )
}
function Transfer(p: ToolProps) {
  const { s, r } = p,
    { guide, c, song, take } = context(p)
  const [rows, set] =
    useState<({ id: string; name: string } & NonNullable<ReturnType<typeof relatedPhrase>>)[]>()
  const [weak, setWeak] = useState(false)
  useEffect(() => {
    let cancel = false
    const scan = async () => {
      set(undefined)
      const target = passages(guide?.frames ?? [], r)
      const out: NonNullable<typeof rows> = []
      for (const item of await songList(c.profile)) {
        if (cancel) return
        if (!item.hasGuide || item.uid === song.uid) continue
        const notes = passages((await songGuide(item)) ?? [], [0, item.duration])
        const best = relatedPhrase(target, notes)
        if (best) out.push({ ...best, id: item.id, name: item.name })
      }
      if (!cancel) set(out.sort((a, b) => a.distance - b.distance))
    }
    void scan().catch(s.error)
    return () => {
      cancel = true
    }
  }, [guide, r[0], r[1]])
  return (
    <>
      <p>
        {tr(
          '두 음 이상 고르면 다른 곡의 도약과 리듬이 비슷한 순서로 표시합니다. 첫 시도에는 가이드가 없습니다.',
          'Select two or more notes. Library matches are ordered by intervals and rhythm. First try without guide.',
          '2音以上を選択。音程差とリズムの近い順です。初回はガイドなし。',
        )}
      </p>
      {!guide && needGuide()}
      {guide && rows?.length === 0 && (
        <p>
          {tr(
            '선택한 음 수와 맞는 가이드가 없습니다. 구간을 줄이거나 다른 곡을 보관함에 넣으세요.',
            'No guides of this length. Shorten the selection or add a song.',
            '音数が合うガイドがありません。範囲を短くするか曲を追加してください。',
          )}
        </p>
      )}
      {rows && rows.length > 0 && !rows.some((x) => x.fit) && (
        <p>{tr('충분히 닮은 소절이 없습니다.', 'No close matches.', '近い候補なし')}</p>
      )}
      {rows?.some((x) => !x.fit) && (
        <Check
          title={tr('차이가 큰 참고 후보도 보기', 'Show weak matches too', '違いの多い候補も表示')}
          value={weak}
          set={setWeak}
        />
      )}
      {rows
        ?.filter((x) => x.fit || weak)
        .map((x) => (
          <div className="tool-line" key={x.id}>
            <b>
              {x.name} · {span(x.range)}
            </b>
            <span>
              {x.fit ? '≈' : tr('방향·간격 차이 큼', 'Different contour', '音程差が大きい')} · {x.count}
              {tr('음', ' notes', '音')} · {signed(x.shift)} ♩ · {x.rate.toFixed(2)}×
            </span>
            {!!x.different.length && (
              <small>
                {tr('다른 음 위치', 'Different at', '違う位置')} {x.different.join(', ')}
              </small>
            )}
            <button
              onClick={async () => {
                await s.loadSong(x.id)
                if (s.library?.id === x.id)
                  record(
                    p,
                    { link: take?.id, text: x.name, tag: '↗' },
                    { silentGuide: true, stage: '화면 숨김', taskRange: true },
                    x.range,
                  )
              }}
            >
              {tr('처음 혼자 부르기', 'First solo try', '初めて一人で歌う')}
            </button>
          </div>
        ))}
      <History p={p} />
    </>
  )
}
export function Next(p: ToolProps) {
  const { s, id, r } = p,
    { c, song, guide, take, voice, add, logs, listen, go } = context(p)
  const [days, setDays] = useState(1),
    [length, setLength] = useState(2),
    [text, write] = useState(''),
    [fade, change] = useState(false)
  const facts = useMemo(
    () => (take && voice && guide ? evidenceFor(song, take, r) : []),
    [take, take?.edits, voice, voice?.frames, guide, guide?.frames, song.lyrics, r[0], r[1]],
  )
  if (id === 'B01') return <Recurring {...p} />
  if (id === 'B05') return <Transfer {...p} />
  if (id === 'B03') {
    const start = async (e: (typeof logs)[number]) => {
      const source = c.records.find((a) => a.id === e.take)
      if (
        !source ||
        e.done ||
        recallDate(e, logs) > Date.now() ||
        logs.some((v) => v.link === e.id && day(v.at) === day())
      )
        return
      await s.recall(source)
      if (s.current?.id !== source.id) return
      record(
        p,
        { link: e.id, text: e.text, tag: tr('첫 시도', 'First try', '初回') },
        {
          stage: '화면 숨김',
          taskRange: true,
          silentGuide: true,
          reviewCriteria: source.conditions?.criteria,
          intent: source.conditions?.intent,
        },
        e.range,
      )
    }
    return (
      <>
        <div className="fields">
          <Num title={tr('며칠 뒤', 'Days later', '何日後')} min={1} max={365} value={days} set={setDays} />
          <Field title={tr('구절', 'Phrase', 'フレーズ')} value={text} set={write} />
        </div>
        <button
          disabled={!take}
          onClick={() => {
            add({ due: daysAfter(Date.now(), days), text: text || song.name, value: days })
          }}
        >
          {tr('복습 예약', 'Schedule recall', '復習を予約')}
        </button>
        {!take && needVoice()}
        {logs
          .filter((e) => e.due)
          .map((e) => {
            const tries = logs.filter((v) => v.link === e.id),
              due = recallDate(e, logs)
            return (
              <div key={e.id} className="tool-line">
                <strong>
                  {e.text} · {date(due)}
                </strong>
                <div className="tools">
                  {listen(
                    c.records.find((t) => t.id === e.take),
                    e.range,
                    '▶ ' + date(e.at),
                  )}
                  <button
                    disabled={e.done || due > Date.now() || !c.records.some((t) => t.id === e.take)}
                    onClick={() => void start(e).catch(s.error)}
                  >
                    {tr('도움 없이 첫 시도', 'First unaided try', '補助なしで歌う')}
                  </button>
                  <Num
                    title={tr('다음 간격 (일)', 'Next interval (days)', '次の間隔（日）')}
                    value={e.values?.[0] ?? Math.max(2, (e.value ?? 1) * 3)}
                    set={(days) => amend(s, e, { values: [days] })}
                    min={1}
                    max={1095}
                  />
                  <button onClick={() => amend(s, e, { due: daysAfter(Math.max(Date.now(), due), days) })}>
                    +{days} d
                  </button>
                  <button onClick={() => amend(s, e, { done: !e.done })}>{e.done ? '↶' : '✓'}</button>
                </div>
                <History p={p} rows={tries} />
              </div>
            )
          })}
      </>
    )
  }
  if (id === 'B04' && !guide) return needGuide()
  if (id === 'B04')
    return (
      <>
        <Check
          title={tr(
            '속도 대신 가이드 크기 조절',
            'Adjust guide level instead of speed',
            '速度の代わりにガイド音量を調整',
          )}
          value={fade}
          set={change}
        />
        {take && <NoteCount score={take.observation?.assessment} />}
        {facts
          .filter((n) => !n.valid || take?.observation?.assessment?.missing?.includes(n.number))
          .slice(0, 1)
          .map((n) => (
            <div key={n.number} className="tool-line">
              <strong>
                {tr('먼저 들을 음', 'Listen first', '先に聴く音')} {n.number} · {span(n.range)}
              </strong>
              <div className="tools">
                {listen(guide, cut(n.range), tr('▶ 목표 듣기', '▶ Target', '▶ 目標音'))}
                {listen(voice, cut(n.range))}
                {go('A06')}
              </div>
            </div>
          ))}
        <Num title={tr('반복', 'Repeats', '回数')} value={length} set={setLength} min={2} max={12} />
        <p>
          {tr(
            '회차 사이에만 5%p 또는 가이드 15%p를 바꿉니다. 판정 보류·포화 시 유지합니다.',
            'Between takes only, ±5 speed points or ±15 guide points. Hold on clipping or uncertain input.',
            '回ごとに速度5または音量15ポイント調整。判定保留時は維持。',
          )}
        </p>
        <div className="tools">
          <button
            disabled={!guide}
            onClick={() => {
              c.originalSetting = { ...c.setting, range: r }
              record(p, {}, { rounds: length, adaptive: fade ? 'guide' : 'speed', rest: 3 }, r)
            }}
          >
            {tr('자동 반복 녹음', 'Adaptive recording', '自動反復録音')}
          </button>
          {c.originalSetting?.source === song.uid && c.originalSetting && (
            <button onClick={() => void c.loadSetting(c.originalSetting!).catch(s.error)}>
              {tr('처음 설정 복원', 'Restore start settings', '初期設定に戻す')}
            </button>
          )}
        </div>
      </>
    )
  if (id === 'B06')
    return (
      <>
        <p>
          {tr(
            '해 보고 싶은 단계만 녹음하세요. 같은 마이크와 거리를 유지하세요.',
            'Pick any steps. Keep the same microphone and distance.',
            '任意の段階だけ録音。同じマイクと距離を保ちます。',
          )}
        </p>
        <Num
          title={tr('다음 비교까지 일수', 'Days to next check', '次回までの日数')}
          min={1}
          max={365}
          value={days}
          set={setDays}
        />
        {[
          '평소 말소리|Speaking|話し声',
          '편한 지속음|Sustained vowel|持続音',
          '짧은 가창|Short song|短い歌',
        ].map((v, i) => (
          <div className="tool-line" key={i}>
            <button
              onClick={() => {
                c.practice({ name: label(v), kind: '자유 연습', duration: 0 }, s.prefs.bpm)
                record(
                  p,
                  { tag: label(v), due: daysAfter(Date.now(), days), value: i },
                  { role: i ? '수강생' : '낭독' },
                )
              }}
            >
              ● {label(v)}
            </button>
            <History p={p} rows={logs.filter((e) => e.value === i)}>
              {(e) => <small>→ {date(e.due!)}</small>}
            </History>
          </div>
        ))}
        <div className="tools">
          {go('J01')}
          {go('E01')}
          {go('D01')}
          {go('L01')}
        </div>
      </>
    )
  if (id === 'B07') {
    const prediction = logs.find((x) => x.take === take?.id && x.tag)
    const signedCt = take?.observation?.assessment?.signed
    const entry = facts.find((x) => x.valid)?.row?.onset
    return (
      <>
        <button onClick={() => record(p, {}, { stage: '화면 숨김', taskRange: true }, r)}>
          {tr('화면을 가리고 한 번 녹음', 'Record with display hidden', '画面を隠して録音')}
        </button>
        {!take ? (
          needVoice()
        ) : !prediction ? (
          <>
            <Field title={tr('표현 선호', 'Preference', '表現の好み')} value={text} set={write} />
            <div className="tools">
              {[
                '낮았음|Flat|低い',
                '늦었음|Late|遅い',
                '잘 모르겠음|Unsure|わからない',
                '표현 선호|Preference|表現の好み',
              ].map((v, i) => (
                <button
                  key={v}
                  onClick={() => {
                    const miss =
                      (i === 0 && signedCt != null && signedCt >= 0) ||
                      (i === 1 && entry != null && entry <= 0)
                    c.predict = undefined
                    add({ tag: label(v), text, values: [i], done: miss })
                    s.emit()
                  }}
                >
                  {label(v)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <Trace lines={[guide?.frames, voice?.frames]} r={r} />
            <b>
              {prediction.tag} · {signed(signedCt, ' ct')} · {signed(entry, ' ms')}
            </b>
            {listen(voice)}
          </>
        )}
        <h4>{tr('추측과 달랐던 소리', 'Different from prediction', '予想と違った音')}</h4>
        <History p={p} rows={logs.filter((e) => e.done)} />
      </>
    )
  }
  if (!guide && id === 'B02' && voice)
    return (
      <>
        <p>
          {tr(
            '가이드가 없는 녹음입니다. 기억하고 싶은 소리를 듣고 다음 연습을 정하세요.',
            'There is no guide. Listen and pick a sound to revisit.',
            'ガイドなし。録音を聴き、もう一度歌いたいところを選びましょう。',
          )}
        </p>
        <div className="tools">
          {listen(voice)}
          {go('B03')}
          {go('C01')}
        </div>
      </>
    )
  if (!guide) return needGuide()
  const notes = passages(guide.frames, r)
  const drill = (a: number, n: number, hold = false, spoken = false) => {
    const chosen = notes.slice(a, a + n)
    if (!chosen.length) return
    const base = chosen[0].start
    const tones = chosen.map((g) => ({
      start: g.start - base + 0.25,
      end: hold ? 2.75 : g.end - base + 0.25,
      note: spoken ? 60 : g.pitch,
    }))
    const exercise = piano(tones, tr('한 번 더', 'Try again', 'もう一度'), s.prefs.a4)
    if (spoken) exercise.kind = '낭독'
    s.setLoop([Math.max(0, base - 240 / s.prefs.bpm), Math.min(s.duration, chosen.at(-1)!.end + 0.35)], true)
    c.practice(exercise, s.prefs.bpm, true)
    c.start({ ...single, intent: spoken ? '리듬만' : '따라 부르기' })
  }
  if (id === 'B08') {
    const valid = clamp(length, 2, Math.max(2, notes.length))
    const extra = voice
      ? passages(voice.frames, r).filter((v) => !facts.some((x) => x.row?.heard === v.start))
      : []
    return (
      <>
        <Trace lines={[guide.frames, voice?.frames]} r={r} />
        <p>
          {tr(
            '마지막부터 두세 음씩 추가합니다. — 는 대응음이 없는 자리입니다.',
            'Add groups from the end. — marks an unpaired note.',
            '末尾から追加。— は未対応。',
          )}
        </p>
        <div className="tools">
          {notes.map((g, i) => (
            <button
              key={i}
              aria-pressed={i >= notes.length - valid}
              onClick={() => setLength(notes.length - i)}
            >
              {noteName(g.pitch)} {signed(facts[i]?.row?.cents, ' ct')}
            </button>
          ))}
        </div>
        {extra.map((v) => (
          <div key={v.start}>
            + {noteName(v.pitch)} {listen(voice, [v.start, v.end])}
          </div>
        ))}
        <div className="tools">
          {[2, 3].map((v) => (
            <button key={v} onClick={() => setLength(Math.min(notes.length, valid + v))}>
              +{v}
            </button>
          ))}
          <button onClick={() => setLength(2)}>↶</button>
          <button disabled={notes.length < 2} onClick={() => drill(notes.length - valid, valid)}>
            ♪ {valid}
          </button>
        </div>
      </>
    )
  }
  if (!take || !voice) return needVoice()
  const spec = taskCriteria(take.conditions)
  const rhythm = spec.mode === 'rhythm'
  const retry = (range: Segment = r) =>
    record(p, { link: take.id }, { reviewCriteria: spec, intent: take.conditions?.intent }, range)
  const valid = facts
    .filter((x) => x.valid && (rhythm ? x.row?.onset != null : x.row?.cents != null && x.row.center != null))
    .map((f) => ({
      ...f,
      score: Math.max(
        rhythm ? 0 : Math.abs(f.row!.center ?? 0) / Math.max(1, spec.cents),
        spec.mode === 'pitch' && !rhythm ? 0 : Math.abs(f.row!.onset ?? 0) / Math.max(1, spec.entry),
        spec.mode === 'pitch' || f.row!.onset == null
          ? 0
          : Math.abs(f.row!.duration) / Math.max(1, spec.length),
        rhythm ? 0 : Math.abs(f.row!.drift ?? 0) / Math.max(1, spec.cents),
      ),
    }))
    .sort((a, b) => a.score - b.score)
  const best = valid[0],
    worst = valid.at(-1)
  return (
    <>
      <NoteCount score={take.observation?.assessment} />
      {facts
        .filter(
          (x) =>
            !x.valid || (!rhythm && x.row?.center == null) || (spec.mode !== 'pitch' && x.row?.onset == null),
        )
        .slice(0, 3)
        .map((f) => (
          <div className="tool-line" key={f.number}>
            <strong>
              {tr('확인할 음', 'Check note', '要確認')} {f.number} · {f.syllable || noteName(f.goal.pitch)}
            </strong>
            <div className="tools">
              {listen(guide, cut(f.range), '♪ ' + span(f.range))}
              {listen(voice, cut(f.range))}
              <button
                onClick={() =>
                  retry([Math.max(0, f.range[0] - 60 / s.prefs.bpm), Math.min(s.duration, f.range[1] + 0.25)])
                }
              >
                {tr('앞 박부터 다시', 'Retry with lead-in', '前拍から')}
              </button>
              {go('A06')}
            </div>
          </div>
        ))}
      {!best ? (
        <>
          <p>
            {tr(
              '판단할 수 있는 음표가 부족합니다. 원음을 듣고 보류 이유를 확인하세요.',
              'Too few reliable notes. Listen and check the review reasons.',
              '判定できる音が不足。録音と保留理由を確認してください。',
            )}
          </p>
          {listen(voice)}
          {go('A06')}
        </>
      ) : (
        <>
          {[best.score <= 1 ? best : null, worst && worst.score > 1 ? worst : null].map((f, i) => {
            if (!f) return null
            const late =
              rhythm ||
              (spec.mode !== 'pitch' &&
                f.row?.onset != null &&
                (Math.abs(f.row.onset) > spec.entry || Math.abs(f.row.duration) > spec.length))
            return (
              <div className="tool-line" key={i}>
                <b>
                  {i ? tr('다음 한 번', 'Next try', '次の一回') : tr('유지하기', 'Keep', '維持')} ·{' '}
                  {f.syllable || noteName(f.goal.pitch)}
                </b>
                <span>
                  {rhythm ? (
                    <>
                      {signed(f.row?.onset, ' ms')} · Δ {signed(f.row?.duration, ' ms')}
                    </>
                  ) : (
                    <>
                      {signed(f.row?.center, ' ct')}{' '}
                      {spec.mode !== 'pitch' && <> · {signed(f.row?.onset, ' ms')}</>} · ↘{' '}
                      {signed(f.row?.drift, ' ct')}
                    </>
                  )}
                </span>
                <Trace lines={[guide.frames, voice.frames]} r={cut(f.range, 0.3)} />
                <div className="tools">
                  {listen(voice, cut(f.range, 0.3))}
                  {!!i && (
                    <button
                      onClick={() =>
                        drill(
                          Math.max(0, f.number - (f.leap ? 3 : 1)),
                          f.leap ? 3 : 1,
                          !f.leap && !late,
                          late,
                        )
                      }
                    >
                      {late
                        ? tr('리듬 낭독', 'Speak in time', 'リズム読み')
                        : f.leap
                          ? tr('도약 전부터', 'Lead up to leap', '跳躍の前から')
                          : tr('끝음 길게', 'Hold the note', '音を伸ばす')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </>
      )}
      <div className="tools">
        <button className="primary" onClick={() => retry()}>
          {tr('같은 소절 다시 부르기', 'Retry phrase', '同じ区間を歌う')}
        </button>
        {go('B03')}
        {go('B05')}
      </div>
    </>
  )
}
