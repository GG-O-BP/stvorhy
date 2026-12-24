import { useState, useMemo, useEffect } from 'react'
import { clamp, noteName, seconds, type Segment } from '../../audio/core.ts'
import { amend } from '../tools/log.ts'
import { type Sheet } from '../score.ts'
import { piano } from '../piano.ts'
import { Check } from '../fields.tsx'
import { context, span, Choose, Trace, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { tr } from '../tools/catalog.ts'
import { SheetInput } from './Align.tsx'
import { useRecording } from './UI.tsx'
import {
  choralPractice,
  isChoirScore,
  choralDrift,
  cuePair,
  partNotes,
  entranceCue,
  duetDemo,
  levels,
} from './choir.ts'
import { examples } from './stpr.ts'

function Setup({ p, load }: { p: ToolProps; load: (v: Sheet) => void }) {
  const { c } = context(p)
  const [sheet, set] = useState<Sheet | undefined>(p.s.song.sheet ?? c.draft)
  const [i, pick] = useState(Number(c.drafts.get('stpr') ?? 0))
  const x = examples[i]
  return (
    <>
      <p>
        {tr(
          '두 성부 이상인 악보에서 내 파트를 고르세요. 원곡으로 돌아갈 수 있습니다.',
          'Choose your line on a score of two or more parts. You can return to your song.',
          '2声以上の楽譜で自分のパートを選択。元の曲に戻れます。',
        )}
      </p>
      <SheetInput p={p} choose={set} />
      {sheet && sheet.parts.length < 2 && (
        <small>{tr('다른 성부가 더 필요합니다.', 'Add a second part.', '別パートも必要です。')}</small>
      )}
      {sheet && sheet.parts.length >= 2 && (
        <>
          <b>{sheet.title}</b>
          <Choose
            name={tr('내 성부', 'My part', '自分のパート')}
            value={String(sheet.selected)}
            set={(v) => set({ ...sheet, selected: +v })}
            items={sheet.parts.map((v, i) => [String(i), v.name])}
          />
          <button onClick={() => load(sheet)}>
            {tr('이 악보로 연습', 'Practice score', 'この楽譜で練習')}
          </button>
        </>
      )}
      <hr />
      <Choose
        name={tr('두 성부 예시 · 건반 연습음', 'Two-part piano drill', '二声の練習用ピアノ')}
        value={String(i)}
        set={(v) => pick(+v)}
        items={examples.map((x, j) => [String(j), x.name])}
      />
      <small>
        すとぷり · {x.writer} ·{' '}
        <a target="_blank" rel="noreferrer" href={x.citation}>
          {tr('인용 출처', 'Source', '引用元')}
        </a>{' '}
        ·{' '}
        {tr(
          '가사 일부와 별도 연습 선율',
          'Quoted text with an independent exercise',
          '歌詞の一部と独自練習旋律',
        )}
      </small>
      <button
        onClick={() => {
          const pair = duetDemo()
          pair.title += ' · ' + x.name
          pair.parts[1].notes[1].text = x.words[0][0]
          pair.parts[0].notes[0].text = x.words
            .slice(1)
            .map((w) => w[0])
            .join('')
          c.drafts.set('stpr', String(i))
          load(pair)
        }}
      >
        {tr('두 성부 예시 열기', 'Open two-part exercise', '二声の例を開く')}
      </button>
    </>
  )
}
type Parts = { p: ToolProps; sheet: Sheet; other: number }
function Fade({ p, sheet, other }: Parts) {
  const { s, r } = p,
    { c, take, song, voice, guide, here, listen, go } = context(p)
  const stored = here.find(
    (e) => !!take && e.take === take.id && e.key === c.key && e.tempo === c.tempo && e.values?.[0] === other,
  )
  const [choice, pick] = useState<number>()
  const reported = !!stored?.values?.[1]
  const flag = (v: boolean) => {
    if (stored) amend(s, stored, { values: [other, +v] })
  }
  const level = clamp(Math.round(stored?.value ?? 0), 0, levels.length - 1)
  const partner = useMemo(() => {
    const notes = partNotes(sheet, other, c.tempo, c.key)
    if (!notes.length || notes.at(-1)!.end >= 900) return
    return piano(notes, sheet.parts[other].name, s.prefs.a4).guide
  }, [other, c.tempo, c.key, sheet, s.prefs.a4])
  const [a, b] = stored?.range ?? r
  const check = useMemo(
    () =>
      voice && take && guide && partner && stored
        ? choralDrift(
            sheet,
            partner,
            voice,
            guide,
            [a, b],
            c.tempo,
            level,
            !!take.conditions?.checked && !take.conditions?.mixed && !reported,
            song.backing,
            s.offset,
          )
        : undefined,
    [voice, take, guide, partner, stored, a, b, c.tempo, level, reported, song.backing, s.offset],
  )
  useEffect(() => p.player.stop(), [partner])
  const current = choice ?? check?.next ?? level
  const sing = (range: Segment, v: number) =>
    record(
      p,
      {
        value: v,
        values: [other],
        tag: sheet.parts[sheet.selected].name,
        text: Math.round(100 * levels[v]) + '%',
      },
      { guideLevel: levels[v], backingLevel: 0.8 },
      range,
    )
  if (!partner || !song.backing || sheet.parts[other].mute || !sheet.parts[other].gain)
    return (
      <p>
        {tr(
          '비교 성부가 음소거되어 있거나 반주가 없습니다. 위에서 다른 성부를 고르거나 아래에서 악보를 다시 여세요.',
          'Comparison part muted or no backing. Choose another part or reopen score.',
          '比較パートがミュート、または伴奏なし。別パートか楽譜を選び直してください。',
        )}
      </p>
    )
  return (
    <>
      <p>
        {tr(
          '선택한 성부에 끌린 마디를 찾습니다. 유니슨은 제외하고, 음이 맞은 구간이 80% 이상이고 이탈이 없을 때 내 소리를 한 단계 줄여 제안합니다.',
          'Find bars pulled into the other part. Unisons are excluded. At 80% matched pitches without drift, try less help.',
          '他パートにつられた小節を探します。ユニゾンを除き、音程一致が80%以上で逸脱がなければ次段階を提案。',
        )}
      </p>
      {check && (
        <>
          <strong>
            {levels[level] * 100}% · {check.correct}/{check.measured} · {tr('이탈 후보', 'Drift', '逸脱候補')}{' '}
            {check.bars.length}
          </strong>
          <Check
            title={tr('녹음에 반주 소리가 들림', 'Backing audible in take', '録音に伴奏の音漏れあり')}
            value={reported}
            set={flag}
          />
          {!check.enough && (
            <p role="status">
              {check.leak || reported
                ? tr(
                    '누음 의심 · 단계를 유지합니다.',
                    'Possible bleed · level held.',
                    '音漏れ候補・段階維持。',
                  )
                : tr(
                    '단계 유지 · 지연 보정과 녹음 상태를 먼저 확인하세요.',
                    'Level held. Check delay and signal quality.',
                    '段階維持。遅延と録音状態を確認。',
                  )}
            </p>
          )}
          {check.enough &&
            check.bars.map((x) => (
              <div className="tool-line" key={x.bar}>
                <b>
                  #{x.bar} · {span(x.range)}
                </b>
                <Trace lines={[guide?.frames, voice?.frames, partner.frames]} r={x.range} />
                <div className="tools">
                  {listen(voice, x.range, '▶ ' + tr('내 녹음', 'My take', '自分の録音') + ' #' + x.bar)}
                  {listen(guide, x.range, '▶ ' + tr('내 성부', 'Target', '目標') + ' #' + x.bar)}
                  {listen(partner, x.range, '▶ ' + sheet.parts[other].name + ' #' + x.bar)}
                  <button onClick={() => sing(x.range, 0)}>
                    ● {tr('이 마디만 100%로', 'Just this bar at 100%', 'この小節を100%で')}
                  </button>
                </div>
              </div>
            ))}
        </>
      )}
      <div className="tools">
        {levels.map((v, i) => (
          <button key={v} onClick={() => pick(i)} aria-pressed={current === i}>
            {100 * v}%
          </button>
        ))}
      </div>
      <div className="tools">
        {listen(guide, r, '▶ ' + tr('내 성부', 'My part', '自分のパート'))}
        {listen(partner, r, '▶ ' + sheet.parts[other].name)}
        <button disabled={r[1] - r[0] < 0.25} onClick={() => sing(r, current)}>
          ● {tr('함께 부르기', 'Sing together', '一緒に歌う')} · {levels[current] * 100}%
        </button>
      </div>
      {go('N106')}
    </>
  )
}
function Entrance({ p, sheet, other }: Parts) {
  const { c, song, listen, take, here, voice, go } = context(p)
  const mine = sheet.selected,
    from = sheet.parts[other]
  const prompts = partNotes(sheet, other, c.tempo, c.key),
    targets = partNotes(sheet, mine, c.tempo, c.key)
  const old = here.find(
    (e) => !!take && e.take === take.id && e.key === c.key && e.tempo === c.tempo && e.values?.[0] === other,
  )
  const [entry, set] = useState(
    old?.values?.[2] ??
      targets.find((n) => prompts.length && prompts[0].start < n.start)?.i ??
      targets[0]?.i ??
      -1,
  )
  const [sel, choose] = useState(old?.values?.[1])
  const [muted, mute] = useState(!!from.mute || !!old?.values?.[3]),
    [useTake, recorded] = useState(false)
  const beginning = targets.find((n) => n.i === entry)?.start ?? 0
  const candidates = prompts.filter((n) => n.start < beginning)
  const prompt = candidates.find((n) => n.i === sel) ?? candidates.at(-1)
  const selected = useRecording(
    p,
    '',
    c.records.filter(
      (t) =>
        t.source === song.uid &&
        t.id !== take?.id &&
        !t.conditions?.mixed &&
        t.conditions?.key === c.key &&
        t.conditions?.tempo === c.tempo,
    ),
    tr('상대 성부 녹음', 'Partner take', '相手パートの録音'),
  )
  const pair = prompt && cuePair(sheet, mine, other, prompt.i, entry, c.tempo, c.key)
  const fallback = muted || !!from.mute || !from.gain
  const cue = useMemo(
    () =>
      pair && (!useTake || selected.other || fallback)
        ? entranceCue(pair, p.s.prefs.a4, fallback, useTake ? selected.other : undefined)
        : undefined,
    [sheet, other, entry, prompt?.i, c.tempo, c.key, p.s.prefs.a4, fallback, useTake, selected.other],
  )
  useEffect(() => p.player.stop(), [cue])
  const opts = (rows: typeof prompts) =>
    rows.map((n): [string, string] => [
      String(n.i),
      seconds(n.start, true) + ' · ' + n.label + (n.text ? ' ' + noteName(n.note) : ''),
    ])
  return (
    <>
      <Choose
        name={tr('내 진입음', 'My entry', '入りの音')}
        items={opts(targets)}
        value={String(entry)}
        set={(v) => {
          set(+v)
          choose(undefined)
        }}
      />
      {prompt && (
        <Choose
          name={tr('상대의 끝말·음', 'Their cue word / note', '相手の語尾・音')}
          items={opts(candidates)}
          value={String(prompt.i)}
          set={(v) => choose(+v)}
        />
      )}
      {pair ? (
        <>
          <strong>
            {from.name} 「{pair.prompt.label}」 → {sheet.parts[mine].name} 「{pair.target.label}」{' '}
            {noteName(pair.target.note)} · {tr('쉼', 'Rest', '休符')} {pair.rest.toFixed(2)} s
          </strong>
          <Check
            title={tr(
              '상대 음소거 · 내 진입음으로 대체',
              'Mute partner · use my starting pitch',
              '相手を消音・自分の入りの音で代用',
            )}
            value={fallback}
            set={mute}
            disabled={from.mute || !from.gain}
          />
          {!fallback && (
            <>
              <Check
                title={tr(
                  '건반 대신 상대의 녹음에서 끝말 듣기',
                  'Hear their recorded word instead of piano',
                  'ピアノの代わりに相手の歌詞を再生',
                )}
                value={useTake}
                set={recorded}
              />
              {useTake &&
                (selected.menu ?? (
                  <small>
                    {tr(
                      '같은 곡·조·속도의 다른 녹음이 필요합니다.',
                      'Need a take of this song, key and speed.',
                      '同じ曲・キー・速度の録音が必要です。',
                    )}
                  </small>
                ))}
            </>
          )}
          {cue ? (
            <>
              <p>
                {tr(
                  '모니터로 신호를 듣고, 진입 시각부터 내 목소리만 녹음합니다.',
                  'Hear the cue. Capture begins on your entry, voice only.',
                  'キューを聞き、入りから声だけ録音します。',
                )}
              </p>
              <div className="tools">
                {listen(cue.samples, undefined, '▶ ' + tr('진입 신호', 'Cue', 'キュー'))}
                {listen(song.guide, pair.range, '▶ ' + pair.target.label)}
                <button
                  onClick={() =>
                    record(
                      p,
                      {
                        tag: from.name,
                        text: pair.prompt.label + ' → ' + pair.target.label,
                        values: [other, pair.prompt.i, entry, +fallback],
                      },
                      {
                        wordCue: cue,
                        backingLevel: 0,
                        silentGuide: true,
                        instruction: pair.prompt.label + ' → ' + pair.target.label,
                      },
                      pair.range,
                    )
                  }
                >
                  ● {tr('신호 듣고 진입', 'Enter on cue', '合図で入る')}
                </button>
              </div>
              {voice &&
                old?.values?.[1] === prompt?.i &&
                old?.values?.[2] === entry &&
                listen(voice, old.range, '▶ ' + tr('내 진입', 'My entrance', '自分の入り'))}
            </>
          ) : (
            <small>
              {tr(
                '진입 전 15초 안에 있는 신호와 해당 구간 녹음을 고르세요.',
                'Choose a recorded cue within 15 s of entry.',
                '入りの前15秒以内のキューと該当録音を選択。',
              )}
            </small>
          )}
        </>
      ) : (
        <small>
          {tr(
            '상대가 먼저 나오는 진입음을 고르세요.',
            'Choose an entry preceded by the other part.',
            '相手の音より後の入りを選択。',
          )}
        </small>
      )}
      {go('N105')}
    </>
  )
}
export default function Choir(p: ToolProps) {
  const { c, song, take, here } = context(p),
    sheet = song.sheet
  const [other, pick] = useState(here.find((e) => e.take === take?.id)?.values?.[0] ?? -1)
  const load = (next: Sheet, keepTime = false) => {
    try {
      const rate = keepTime ? c.tempo : 1,
        key = keepTime ? c.key : 0
      const render = choralPractice(next, rate, key, p.s.prefs.a4)
      const range: Segment =
        keepTime && p.r[1] <= render.duration && p.r[1] > p.r[0] ? [...p.r] : [0, render.duration]
      c.practice(render, keepTime ? p.s.prefs.bpm : clamp(Math.round(next.tempo[0].bpm), 40, 220), true)
      Object.assign(p.s, { baseTempo: rate, baseKey: key, baseBackingKey: key })
      pick(-1)
      c.browse(p.id, range)
    } catch (e) {
      p.s.error(e)
    }
  }
  if (!sheet || sheet.parts.length < 2) return <Setup p={p} load={load} />
  if (!isChoirScore(song) || p.s.offset !== 0 || c.key !== c.backingKey)
    return (
      <>
        <p>
          {tr(
            '현재 반주에는 내 성부가 들어 있을 수 있습니다. 악보의 성부만 사용해 지금 조와 속도로 연습본을 엽니다.',
            'The current backing may include your part. Use just the score voices in the current key and tempo.',
            '今の伴奏には自分の声部が含まれる可能性があります。今のキーと速度で楽譜の声部だけを使います。',
          )}
        </p>
        <button onClick={() => load(sheet, true)}>
          {tr('현재 조로 합창 연습', 'Practice choir in current key', '今のキーで合唱練習')} ·{' '}
          {sheet.parts[sheet.selected].name}
        </button>
        <Setup p={p} load={load} />
      </>
    )
  const choices = sheet.parts.flatMap((v, i): [string, string][] =>
    i === sheet.selected ? [] : [[String(i), v.name]],
  )
  const ix = sheet.parts[other] && other !== sheet.selected ? other : +choices[0][0]
  const child = { p, sheet, other: ix }
  return (
    <>
      <b>
        {sheet.title} · {sheet.parts[sheet.selected].name}
      </b>
      <Choose
        name={tr('연습할 성부', 'Part to sing', '歌うパート')}
        value={String(sheet.selected)}
        items={sheet.parts.map((v, i) => [String(i), v.name])}
        set={(v) => load({ ...sheet, selected: +v }, true)}
      />
      <Choose
        name={tr('상대 성부', 'Partner part', '相手パート')}
        value={String(ix)}
        items={choices}
        set={(v) => pick(+v)}
      />
      {(sheet.parts[ix].mute || !sheet.parts[ix].gain) && (
        <button
          onClick={() =>
            load(
              {
                ...sheet,
                parts: sheet.parts.map((v, i) =>
                  i === ix ? { ...v, mute: false, gain: v.gain || 0.55 } : v,
                ),
              },
              true,
            )
          }
        >
          {tr('상대 성부 소리 켜기', 'Unmute partner', '相手の声部を有音にする')}
        </button>
      )}
      {p.id === 'N105' ? (
        <Fade {...child} key={song.uid + '-' + ix} />
      ) : (
        <Entrance {...child} key={song.uid + '-' + ix} />
      )}
      <details>
        <summary>
          {tr(
            '다른 악보·성부 · 악보 본래 속도로',
            'Other score or part · original score tempo',
            '別の楽譜・声部・楽譜の元のテンポ',
          )}
        </summary>
        <Setup p={p} load={load} />
      </details>
    </>
  )
}
