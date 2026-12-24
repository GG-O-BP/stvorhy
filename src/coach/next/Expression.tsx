import { Command } from '../../Command.tsx'
import { useEffect, useMemo, useState, useRef } from 'react'
import { type Segment, seconds, midi, noteName, SR, clamp } from '../../audio/core.ts'
import { Field, Num, Check } from '../fields.tsx'
import { label, title, tr } from '../tools/catalog.ts'
import {
  context,
  span,
  Trace,
  signed,
  cut,
  Choose,
  History,
  needVoice,
  needGuide,
  type ToolProps,
} from '../tools/shared.tsx'
import { amend, type LogItem } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { standard, criteriaAtTempo } from '../criteria.ts'
import { joinAudio } from '../tools/audio.ts'
import { excerpt } from '../listening.ts'
import { passages } from '../notes.ts'
import { pianoPlan } from '../piano.ts'
import { selectedFrames, voiced } from '../analysis.ts'
import { regionCues, timing } from '../tools/words.ts'
import { useBlob } from '../tools/Film.tsx'
import { beatLocation, phraseSlots } from './mora.ts'
import { Plot, Retry, useRecording, overlap } from './UI.tsx'
import {
  pins,
  components,
  bend,
  vibratoEntry,
  release,
  backingRest,
  shapeLevels,
  groupRun,
  runCheck,
  quizScore,
} from './expression.ts'

const shapes = { rise: 'しゃくり', turn: 'こぶし', fall: 'フォール' }
const secondsText = (v?: number) => (v == null ? '—' : seconds(v, true))
const focusLabel = () => tr('표현', 'Expression', '表現')
function Candidates(p: ToolProps) {
  const { r } = p,
    { guide, voice, c, b, song, go, listen, add, take, here } = context(p)
  const [filter, set] = useState(''),
    [n, more] = useState(12)
  const all = useMemo(() => (voice ? pins(voice.frames, guide?.frames ?? [], r) : []), [voice, guide, ...r])
  if (!voice) return needVoice()
  if (take?.conditions?.mixed)
    return (
      <>
        {tr('한 사람의 녹음에서 찾아 주세요.', 'Choose a solo recording.', '独唱の録音を選択。')}
        {go('A06')}
      </>
    )
  const hidden = here.filter((e) => e.take === take?.id && e.tag === '×')
  const items = all.filter(
    (q) =>
      (!filter || filter === q.type) &&
      !hidden.some((e) => e.text === q.type && span(e.range) === span(q.range)),
  )
  const key = song.uid ?? '',
    spec = criteriaAtTempo(b.criteria?.[key] ?? take?.conditions?.criteria ?? standard, c.tempo),
    confirmed = spec.expression ?? []
  const series = Object.entries(shapes).flatMap(([type, label]) => {
    const list = items.filter((q) => q.type === type)
    return list.length > 1 ? [{ type, label, list: list.slice(0, 8) }] : []
  })
  const patch = (next: typeof confirmed) =>
    c.update({ criteria: { ...b.criteria, [key]: criteriaAtTempo({ ...spec, expression: next }, c.tempo) } })
  return (
    <>
      <p>
        {tr(
          '음의 앞·가운데·끝을 훑은 후보입니다. 들은 뒤 채택하면 A05의 표현 구간으로 분리합니다.',
          'Listen before adding an estimated gesture to A05.',
          '音の始め・中・終わりから推定。試聴して採用するとA05に反映。',
        )}
      </p>
      <Choose
        name={focusLabel()}
        items={[['', tr('전체', 'All', 'すべて')], ...(Object.entries(shapes) as [string, string][])]}
        value={filter}
        set={set}
      />
      <b>
        {items.length} · {tr('후보', 'Candidates', '候補')}
      </b>
      {series.length > 0 && (
        <div className="tools">
          {series.map(({ type, label, list }) => {
            const name = tr('이어 듣기', 'Play sequence', '続けて聴く') + ' · ' + label + ' × ' + list.length
            return (
              <button
                key={type}
                onClick={() => {
                  const clips = list.map((x) => excerpt(voice, cut(x.range))).filter((x) => !!x)
                  if (clips.length) p.player.play(name, [joinAudio(clips, 0.3)], r)
                }}
              >
                ▶ {name}
              </button>
            )
          })}
        </div>
      )}
      {items.slice(0, n).map(({ type, range, cents }) => {
        const active = confirmed.find((q) => q.type === type && span(q.range) === span(range))
        return (
          <div key={type + span(range)} className="tool-line">
            <strong>
              {shapes[type]} · {signed(cents, ' ct')}
            </strong>
            <Trace lines={[guide?.frames, voice.frames]} r={cut(range)} />
            <div className="tools">
              {listen(voice, cut(range), '▶ ' + span(range))}
              <button
                disabled={!key}
                aria-pressed={!!active}
                onClick={() =>
                  patch(active ? confirmed.filter((q) => q !== active) : [...confirmed, { type, range }])
                }
              >
                {active ? tr('채택 취소', 'Undo', '採用を戻す') : tr('채택', 'Accept', '採用')}
              </button>
              {!active && (
                <button onClick={() => add({ tag: '×', range, text: type })}>
                  {tr('후보 숨기기', 'Dismiss', '非表示')}
                </button>
              )}
              <button onClick={() => c.browse('N050', range)}>
                {tr('수업에 표시', 'Mark for class', '授業用に記録')}
              </button>
            </div>
          </div>
        )
      })}
      {items.length > n && (
        <button onClick={() => more(n + 12)}>{tr('더 보기', 'More', 'もっと見る')}</button>
      )}
      {!!hidden.length && (
        <button onClick={() => c.update({ entries: b.entries?.filter((e) => !hidden.includes(e)) })}>
          {tr('숨긴 후보 복원', 'Restore hidden', '非表示を解除')} · {hidden.length}
        </button>
      )}
      {!items.length && (
        <p>
          {tr(
            '분명한 변화가 없으면 구간을 바꾸거나 A05에서 직접 표시하세요.',
            'Change range or mark a gesture manually in A05.',
            '区間の変更またはA05で手動指定。',
          )}
        </p>
      )}
      <div className="tools">
        {go('A05')}
        <Retry p={p} />
      </div>
      {confirmed
        .filter((x) => !filter || filter === x.type)
        .map((q, i) => (
          <div key={i} className="tools">
            {shapes[q.type]} {listen(voice, cut(q.range), '▶ ' + span(q.range))}
            <button onClick={() => patch(confirmed.filter((x) => x !== q))}>×</button>
          </div>
        ))}
    </>
  )
}
function OneNote(p: ToolProps) {
  const { s, r } = p,
    { voice, guide, take, c } = context(p)
  const [sel, choose] = useState(-1)
  const notes = useMemo(
    () => passages((guide ?? voice)?.frames ?? [], r, true).filter((n) => n.end - n.start >= 0.45),
    [voice, guide, ...r],
  )
  if (!voice) return needVoice()
  const i = notes[sel]
    ? sel
    : notes.reduce((k, q, i) => (q.end - q.start > notes[k].end - notes[k].start ? i : k), 0)
  const note = notes[i]
  const range: Segment = note ? [note.start, Math.min(note.end, r[1])] : r
  return (
    <>
      {note && (
        <Choose
          name={tr('한 음 선택', 'Select a note', '一音を選択')}
          value={String(i)}
          set={(v) => choose(+v)}
          items={notes.map((n, i) => [String(i), noteName(n.pitch) + ' · ' + span([n.start, n.end])])}
        />
      )}
      {!note && (
        <p>{tr('길게 부른 한 음을 선택하세요.', 'Select a sustained note.', '伸ばした音を選択。')}</p>
      )}
      {take?.conditions?.mixed ? (
        tr('한 사람의 녹음이 필요합니다.', 'Requires one voice.', '独唱が必要です。')
      ) : p.id === 'N044' ? (
        <Vibrato key={range.join('/')} {...p} r={range} />
      ) : (
        <Drift {...p} r={range} />
      )}
      <div className="tools">
        <Retry p={p} r={range} />
        <button onClick={() => c.browse(p.id === 'N044' ? 'N045' : 'N044', range)}>
          {p.id === 'N044'
            ? tr('밀림과 떨림 듣기', 'Listen to drift and vibrato', 'ずれと揺れを聴く')
            : tr('비브라토 시작 박', 'Vibrato entry', '開始拍')}
        </button>
      </div>
      {s.free && (
        <small>
          {tr(
            '자유 박자에서는 설정한 BPM을 사용합니다.',
            'Uses the selected BPM in free time.',
            '自由拍では設定BPMを使用。',
          )}
        </small>
      )}
    </>
  )
}
function Vibrato(p: ToolProps) {
  const { s, r } = p,
    { voice, c, listen, take, here, add } = context(p)
  const refs = c.overlapping(r).filter((t) => t.id !== take?.id)
  const {
    menu,
    other,
    take: reference,
  } = useRecording(
    p,
    refs.find((v) => v.role === '강사 시범')?.id ?? '',
    refs,
    tr('시범', 'Model', '手本'),
    !!s.song.guide,
  )
  const goal = here.find(
    (e) => e.tag === '♩' && e.range.every((t, i) => Math.abs(t * e.tempo - r[i] * c.tempo) < 0.024),
  )
  const [target, set] = useState(goal?.value ?? 2),
    [ratio, scale] = useState(false)
  const bpm = (take?.conditions?.bpm ?? s.prefs.bpm) * c.tempo
  const lines = [voice, other].map((track, i) => {
    const speed = i ? (reference?.conditions?.bpm ?? s.prefs.bpm) * c.tempo : bpm
    const result = track && vibratoEntry(track.frames, r, speed, target)
    const slope = ratio ? 1 / (result?.duration ?? r[1] - r[0]) : speed / 60
    const x = (t: number) => (t - (result?.first ?? r[0])) * slope
    return {
      result,
      marks: result ? [x(result.start), x(result.start + result.cycle)] : [],
      end: (result?.duration ?? r[1] - r[0]) * slope,
      curve: track
        ? selectedFrames(track.frames, r)
            .filter(voiced)
            .map((f) => ({ t: x(f.t), y: midi(f.hz) }))
        : [],
    }
  })
  const a = lines[0].result,
    b = lines[1].result
  return (
    <>
      {menu}
      <div className="fields">
        <Num
          title={tr('목표 시작 박', 'Start on beat', '開始拍')}
          min={1}
          max={32}
          step={0.25}
          value={target}
          set={set}
        />
        <button
          disabled={goal?.value === target}
          onClick={() => add({ tag: '♩', value: target, take: undefined })}
        >
          {goal?.value === target
            ? tr('저장됨', 'Saved', '保存済み')
            : tr('목표 저장', 'Save target', '目標を保存')}
        </button>
      </div>
      <Check
        title={tr('길이를 100%로 맞춰 겹치기', 'Normalize durations', '長さを100%に揃える')}
        value={ratio}
        set={scale}
      />
      <Plot
        description={tr('첫 주기와 직선 구간', 'First cycle and straight tone', '最初の周期と直音')}
        lines={lines.map((x) => x.curve)}
        marks={lines.flatMap((x) => x.marks)}
        range={[0, Math.max(...lines.map((x) => x.end))]}
        gap={0.15}
      />
      <small>
        {ratio ? '0 – 100%' : '♩ 1 – ' + (1 + Math.max(...lines.map((x) => x.end))).toFixed(2)} ·{' '}
        {tr('세로선 사이가 첫 주기', 'Vertical lines mark the first cycle', '縦線間が最初の一周期')}
      </small>
      {lines.map(({ result: v }, i) => (
        <div className="tool-line" key={i}>
          {listen(
            i ? other : voice,
            r,
            i
              ? tr('▶ 시범 · 점선', '▶ Model · dashed', '▶ 手本・破線')
              : tr('▶ 내 소리 · 실선', '▶ Me · solid', '▶ 自分・実線'),
          )}
          {v ? (
            <>
              <strong>
                ♩ {v.beat.toFixed(2)} · {Math.round(v.ratio * 100)}% · {signed(v.offset, ' ms')}
              </strong>
              <small>
                {tr('곧은 소리', 'Straight tone', '直音')} {v.delay.toFixed(2)}s ·{' '}
                {tr('이후 폭', 'Following depth', '以降の幅')} {v.width.toFixed()} ct
              </small>
            </>
          ) : (
            <small>
              {tr(
                '안정적인 주기를 더 길게 녹음하세요.',
                'Need more consistent cycles.',
                '安定した周期が不足。',
              )}
            </small>
          )}
        </div>
      ))}
      {a && b && (
        <b>
          {tr('시범과의 차이', 'Difference from model', '手本との差')}{' '}
          {ratio ? signed(100 * (a.ratio - b.ratio), '%p') : signed(a.beat - b.beat, ' ♩')} ·{' '}
          {signed(a.width - b.width, ' ct')}
        </b>
      )}
    </>
  )
}
function Drift(p: ToolProps) {
  const { r } = p,
    { voice, listen } = context(p)
  const data = components(voice!.frames, r)
  if (!data?.width)
    return (
      <p>
        {tr(
          '주기가 충분한 한 음을 다시 선택하세요.',
          'Select a note with regular cycles.',
          '周期の続く一音を選択。',
        )}
      </p>
    )
  const anchor = data.part.find((x) => x.hz)!.center
  const play = (kind: 'drift' | 'osc', name: string) => {
    const x = excerpt(voice!, r)
    if (!x || x.length > SR * 30) return
    p.player.play(
      name,
      [
        bend(
          x,
          r[0],
          data.part.map((q) => ({ ...q, shift: -0.8 * q[kind] })),
        ),
      ],
      r,
    )
  }
  const curves = ['drift', 'osc'].map((_, i) =>
    data.part.filter((q) => q.hz).map((q) => ({ t: q.t, y: 100 * ((i ? q.center : midi(q.hz)) - anchor) })),
  )
  return (
    <>
      <strong>
        {tr('중심 변화', 'Drift', '中心の変化')} {signed(data.drift, ' ct')} ·{' '}
        {tr('떨림 폭', 'Depth', '揺れ幅')} {data.width.toFixed()} ct
      </strong>
      <Plot range={r} lines={curves} description={tr('원음과 중심선', 'Sound and centre', '原音と中心線')} />
      <small>
        {tr(
          '실선은 원음, 점선은 중심선입니다. 가상 소리는 해당 변화만 80% 줄입니다.',
          'Solid original and dashed centre in cents. Auditions reduce one component by 80%.',
          '実線は原音、破線は中心線。試聴は一成分を80%抑制。',
        )}
      </small>
      <div className="tools">
        {listen(voice, r, tr('▶ 원음', '▶ Original', '▶ 原音'))}
        {(['drift', 'osc'] as const).map((k, i) => {
          const name = i
            ? tr('가상 · 떨림 줄이기', 'Virtual · less vibrato', '仮想・揺れを抑える')
            : tr('가상 · 밀림 줄이기', 'Virtual · less drift', '仮想・ずれを抑える')
          return (
            <button key={k} disabled={r[1] - r[0] > 30} onClick={() => play(k, name)}>
              ▶ {name}
            </button>
          )
        })}
      </div>
    </>
  )
}

function Dynamics(p: ToolProps) {
  const { s, r } = p,
    { voice, guide, c, here, add, song, take, listen } = context(p)

  const goal = here.find(
    (e) => e.tag === '▲' && e.range.every((t, i) => Math.abs(t * e.tempo - r[i] * c.tempo) < 0.024),
  )
  const factor = (goal?.tempo ?? c.tempo) / c.tempo
  const [focus, set] = useState(goal?.text ?? ''),
    [peak, at] = useState(goal?.value != null ? goal.value * factor : (r[0] + r[1]) / 2)
  const refs = c.related.filter((t) => !t.conditions?.mixed)
  const initial = goal?.link === 'guide' ? '' : (goal?.link ?? refs.find((t) => t.id !== take?.id)?.id ?? '')
  const { menu, other, take: ref } = useRecording(p, initial, refs, undefined, !!guide)
  const [start, mark] = useState(goal?.values?.[0] != null ? goal.values[0] * factor : r[0])
  if (!voice) return needVoice()
  const center = clamp(peak, ...r)
  const duration = r[1] - r[0],
    q: Segment = [start, start + duration]
  const a = take?.conditions?.mixed
    ? undefined
    : shapeLevels(voice.frames, r, take?.conditions?.input?.agc !== false)
  const b = other && shapeLevels(other.frames, q, ref ? ref.conditions?.input?.agc !== false : false)
  const saved =
    goal?.text === focus &&
    goal?.value != null &&
    Math.abs(goal.value * factor - center) < 0.001 &&
    goal.link === (ref?.id ?? 'guide') &&
    Math.abs((goal.values?.[0] ?? 0) * factor - start) < 0.001
  return (
    <>
      <p>
        {tr(
          '한 단어나 모라를 고른 뒤 가장 크게 부를 시점을 정하세요.',
          'Choose the word to stress and a peak time.',
          '強調する言葉と音量の頂点を選択。',
        )}
      </p>
      <div className="jp-units">
        {regionCues(song.lyrics?.cues ?? [], r, s.duration).map(({ cue, i }) => (
          <button
            key={i}
            onClick={() => {
              set(cue.original ?? cue.text)
              at(cue.t)
            }}
          >
            {cue.original ?? cue.text}
          </button>
        ))}
      </div>
      <div className="fields">
        <Field title={tr('중심어', 'Emphasis', '強調語')} value={focus} set={set} />
        <Num
          title={tr('최대 지점 (초)', 'Peak (s)', '頂点 (秒)')}
          min={r[0]}
          max={r[1]}
          step={0.01}
          value={center}
          set={at}
        />
      </div>
      {menu}
      {other && (
        <Num
          title={tr('다른 후렴 시작 (초)', 'Other chorus start (s)', '別のサビ開始 (秒)')}
          min={0}
          max={Math.max(0, s.duration - duration)}
          set={mark}
          step={0.01}
          value={start}
        />
      )}
      <button
        disabled={saved}
        onClick={() =>
          add({
            tag: '▲',
            text: focus,
            value: center,
            values: [start],
            take: undefined,
            link: ref?.id ?? 'guide',
          })
        }
      >
        {saved
          ? tr('목표 저장됨', 'Goal saved', '目標を保存済み')
          : tr('강약 목표 저장', 'Save goal', '目標を保存')}
      </button>
      {a && (!other || b) ? (
        <>
          <Plot
            description={tr('중앙값 대비 음량', 'Relative to median', '中央値に対する音量')}
            range={r}
            lines={[a.curve, b?.curve.map((o) => ({ ...o, t: o.t - start + r[0] })) ?? []]}
            marks={[center]}
          />
          <p>
            {tr(
              '개별 유성부 중앙값 기준 dB · 최대 지점과 목표 시차',
              'dB relative to each voiced median · peak vs goal',
              '有声部中央値からのdB・頂点と目標の差',
            )}
            <br />
            {signed((a.max.t - center) * 1000, ' ms')}
            {b ? ' / ' + signed((b.max.t - start + r[0] - center) * 1000, ' ms') : ''}
          </p>
        </>
      ) : (
        <p>
          {tr(
            '자동 게인 설정, 과입력, 누음 또는 유성부 부족으로 비교를 보류합니다.',
            'Check AGC, clipping, bleed and voiced duration. Comparison withheld.',
            '自動ゲイン・過入力・音漏れ・有声部不足で比較保留。',
          )}
        </p>
      )}
      <div className="tools">
        {listen(voice, r, tr('▶ 원래 크기 · 실선', '▶ Original level · solid', '▶ 原音・実線'))}
        {listen(other, q, tr('▶ 비교 · 점선', '▶ Comparison · dashed', '▶ 比較・破線'))}
        <Retry p={p} />
      </div>
    </>
  )
}
const releases = { fade: '점감|Fade|フェード', cut: '끊기|Cut|切る', fall: '내리기|Fall|フォール' }
function Release(p: ToolProps) {
  const { r } = p,
    { voice, take, guide, song, here, add, listen, go } = context(p)
  const saved = here.find(
    (e) =>
      e.value != null &&
      e.tag in releases &&
      Math.abs(e.range[1] * e.tempo - r[1] * context(p).c.tempo) < 0.05,
  )
  const [type, set] = useState(saved?.tag ?? 'fade')
  const last = passages((guide ?? voice)?.frames ?? [], r, true).at(-1)
  const target = last?.end ?? r[1]
  const zoom: Segment = [Math.max(r[0], target - 0.9), Math.min(song.duration, target + 0.55)]
  const rest = song.backing && backingRest(song.backing, p.s.offset, zoom, target)
  const slot = phraseSlots(song, r)
    .filter((x) => x.range[0] <= target + 0.05)
    .at(-1)
  const d =
    slot &&
    voice &&
    timing(voice, song.lyrics!.cues, slot.index, !!take?.conditions?.checked, undefined, slot.part)
  const a = voice && !take?.conditions?.mixed && release(voice.frames, zoom, take?.conditions?.gate, target)
  const agc = take?.conditions?.input?.agc !== false
  return (
    <>
      <Choose
        name={tr('마지막 모음의 목표', 'Release goal', '語尾の目標')}
        value={type}
        set={set}
        items={Object.entries(releases).map(([id, v]) => [id, label(v)])}
      />
      <strong>
        {slot?.m.kana} · {tr('가이드 유성 종료', 'Guide F0 end', 'ガイドの有声終了')}{' '}
        {guide ? secondsText(last?.end) : '—'}
      </strong>
      <Trace r={zoom} lines={[guide?.frames, voice?.frames]} />
      {song.backing && (
        <small>
          {tr('반주 쉼 후보', 'Possible backing rest', '伴奏の休止候補')} ·{' '}
          {rest ? span(rest) : tr('확인 필요', 'Check by ear', '要確認')}
        </small>
      )}
      {a && voice && (
        <>
          <Plot
            description={tr('끝 음량과 종료 시각', 'Level and release times', '語尾の音量と終了')}
            range={zoom}
            lines={[selectedFrames(voice.frames, zoom).map((f) => ({ t: f.t, y: f.level }))]}
            marks={[target, a.voiced, a.audible, ...(rest ?? [])]}
          />
          <p>
            {tr('마지막 모음 · 끝 자음 추정', 'Final vowel · closing consonant', '最後の母音・末尾子音')}　
            {secondsText(d?.vowel)} · {secondsText(d?.coda)}
            <br />
            {tr('피치 종료 · 소리 종료 추정', 'F0 · sound end estimates', '音程・音の推定終了')}　
            {secondsText(a.voiced)} · {secondsText(a.audible)}
          </p>
          <strong>
            {agc
              ? tr('자동 게인 · 강약 판정 보류', 'AGC · loudness unavailable', '自動ゲイン・強弱保留')
              : label(releases[a.shape]) + ' ' + signed(a.drop, ' dB')}{' '}
            · {signed(a.fall, ' ct')}
          </strong>
        </>
      )}
      <small>
        {tr(
          '잡음도 들릴 수 있습니다. 반주를 듣고 쉼의 위치를 확인하세요.',
          'Tail noise may remain. Check rests against the backing.',
          '雑音の可能性があります。伴奏で休みを確認。',
        )}
      </small>
      <div className="tools">
        {listen(voice, zoom, tr('▶ 끝음', '▶ Release', '▶ 語尾'))}
        {listen(guide, zoom, tr('▶ 가이드', '▶ Guide', '▶ ガイド'))}
        {song.backing &&
          listen(
            { samples: song.backing, start: p.s.offset, frames: [] },
            zoom,
            tr('▶ 반주', '▶ Backing', '▶ 伴奏'),
          )}
        {go('F04')}
        <button
          onClick={() => {
            add({ tag: type, value: target, text: slot?.m.kana ?? '', take: undefined })
            record(p, { tag: '●', text: label(releases[type as keyof typeof releases]) }, {}, r)
          }}
        >
          ● {tr('목표로 부르기', 'Try this goal', '目標で歌う')}
        </button>
      </div>
    </>
  )
}
type RunReturn = { uid: string; source?: string; r: Segment; pattern: string; shift: number; part: string }
const patternSource = new WeakMap<() => void, RunReturn>()
function Runs(p: ToolProps) {
  const { r, s } = p,
    { guide, listen, voice, c, here, song } = context(p)
  const prior = c.before && patternSource.get(c.before)
  const temp = prior?.uid === song.uid ? prior : undefined
  const key = 'N048-' + song.uid + '-' + r.join(',')
  const saved = c.drafts.get(key)?.split('/')
  const [pattern, change] = useState(temp?.pattern ?? saved?.[0] ?? '3+3'),
    [shift, set] = useState(temp?.shift ?? Number(saved?.[1] ?? 0)),
    [part, syllable] = useState(temp?.part ?? saved?.[2] ?? 'ら')
  const groups = pattern.split('+').map(Number)
  const tones = useMemo(
    () => (guide ? groupRun(guide.frames, temp ? [0, song.duration] : r, groups, shift, part) : []),
    [guide, song.duration, temp, r[0], r[1], pattern, shift, part],
  )
  if (!guide) return needGuide()
  const valid = tones.length > 0 && tones.at(-1)!.end < 120
  const render = () => pianoPlan(tones, '♫ ' + pattern + ' · ' + part, 440).render()
  const test = voice && runCheck(guide.frames, voice.frames, r)
  const restore = () => {
    p.player.stop()
    if (!temp || !c.before) return
    c.before()
    c.browse(p.id, s.song.uid === temp.source ? temp.r : c.range)
  }
  const accent = tr('▶ 강조 듣기', '▶ Accents', '▶ 強調')
  return (
    <>
      <p>
        {tr(
          '같은 음 순서로 묶음마다 강조할 자리를 바꾸세요.',
          'Move the accent in each group without changing note order.',
          '音の順番を保ち、まとまりごとにアクセントを移す。',
        )}
      </p>
      {temp ? (
        <strong>
          {pattern} · {tr('강조', 'Accent', '強調')} {shift + 1} · {part}
        </strong>
      ) : (
        <div className="fields">
          <Choose
            name={tr('묶음', 'Grouping', 'まとまり')}
            value={pattern}
            set={(v) => {
              change(v)
              set(0)
            }}
            items={['3+3', '2+2+2', '2+3', '3+2', '4+4'].map((k) => [k, k])}
          />
          <Choose
            name={tr('강조', 'Accent', '強調')}
            value={String(shift)}
            set={(n) => set(+n)}
            items={[0, 1, 2, 3].slice(0, Math.min(...groups)).map((i) => [String(i), String(i + 1)])}
          />
          <Choose
            name={tr('소리', 'Sound', '音')}
            value={part}
            set={syllable}
            items={['ら', 'た', 'な', 'あ'].map((x) => [x, x])}
          />
        </div>
      )}
      <div className="jp-units">
        {tones.map((n, i) => (
          <span data-kind={n.accent ? 'stop' : 'plain'} key={i}>
            {n.accent ? '› ' : ''}
            {noteName(n.note)}
          </span>
        ))}
      </div>
      <div className="tools">
        {valid &&
          (temp ? (
            listen(guide, [0, song.duration], accent)
          ) : (
            <button
              onClick={() => {
                if (p.player.playing === accent) return p.player.stop()
                const demo = render()
                p.player.play(accent, [demo.guide!], [0, demo.duration])
              }}
            >
              {p.player.playing === accent ? '■ ' : ''}
              {accent}
            </button>
          ))}
        {listen(voice, r, tr('▶ 내 소리', '▶ My voice', '▶ 自分の声'))}
        {temp && (
          <button data-run-return="" onClick={restore}>
            {tr('원래 가사로 돌아가기', 'Return to lyrics', '元の歌詞に戻る')}
          </button>
        )}
        {valid && !temp && (
          <button
            onClick={() => {
              p.player.stop()
              const demo = render()
              c.drafts.set(key, [pattern, shift, part].join('/'))
              const bpm = s.prefs.bpm
              c.practice(demo, bpm, true)
              if (c.before)
                patternSource.set(c.before, {
                  uid: demo.uid!,
                  source: song.uid,
                  r: [...r],
                  pattern,
                  shift,
                  part,
                })
              record(
                { ...p, r: [0, demo.duration] },
                { text: pattern + ' · ' + part, tag: '♫', value: shift + 1, link: song.uid, values: [...r] },
                { intent: '따라 부르기' },
              )
            }}
          >
            ● {tr('음형으로 부르기', 'Try the pattern', '音型を歌う')}
          </button>
        )}
        {valid && <Retry p={p} />}
        {!temp && song.lyrics?.language === 'ja' && (
          <button onClick={() => c.browse('JP', r)}>
            {tr('일본어 가사 확인', 'Check Japanese lyrics', '日本語の歌詞を確認')} →
          </button>
        )}
      </div>
      {!valid && (
        <small>
          {tr(
            '2분 이내로 음을 포함한 구간을 선택하세요.',
            'Select up to 2 min of notes.',
            '音のある2分以内の区間を選択。',
          )}
        </small>
      )}
      {test && (
        <p>
          {test
            .map(
              (n) =>
                n.index +
                ' ' +
                (n.offset == null
                  ? tr('미대응', 'Unmatched', '未対応')
                  : s.current?.conditions?.checked
                    ? signed(n.offset, ' ms')
                    : '✓'),
            )
            .join(' · ')}
        </p>
      )}
      {!!here.length && <History p={p} rows={here.slice(0, 8)} />}
    </>
  )
}

const styles = ['곧게|Straight|真っ直ぐ', '장식적으로|Ornamented|装飾的', '말하듯|Conversational|語るように']
const tonicName = (n: number) =>
  noteName(n) + (n !== Math.round(n) ? ' ' + signed((n - Math.round(n)) * 100, ' ct') : '')
function Models(p: ToolProps) {
  const { s, r, id } = p,
    { c, here, guide, listen, voice, add, song, go } = context(p)
  const traditional = id === 'N050'
  const [style, pick] = useState(traditional ? '演歌' : '0'),
    [name, type] = useState(''),
    [freedom, edit] = useState(''),
    [personal, describe] = useState(''),
    [own, interpret] = useState(false)
  const examples = here.filter(
    (e) => e.tag === '♫' && e.take && e.key === c.key && e.tempo === c.tempo && overlap(e.range, r),
  )
  const refs = c.overlapping(r)
  const { menu, other, take, choose } = useRecording(
    p,
    c.drafts.get(id + 'model') ?? refs.find((t) => t.role === '강사 시범')?.id ?? s.current?.id ?? '',
    refs,
  )
  const [key, root] = useState(() =>
    clamp(Math.round(10 * (passages(guide?.frames ?? [], r, true)[0]?.pitch ?? 60)) / 10, 21, 108),
  )
  const beat = beatLocation(song.sheet, r[0], s.prefs.bpm, c.tempo)
  const [bar, measure] = useState(beat?.bar ?? 1),
    [position, move] = useState(beat?.beat ?? 1)
  const tag = traditional ? style : label(styles[+style])
  const details = {
    tag: '♫',
    text: tag + (name.trim() ? ' · ' + name.trim() : ''),
    author: c.book.teacher ? 'teacher' : 'self',
    data: freedom,
    values: traditional ? [key, bar, position] : undefined,
  }
  return (
    <>
      <p>
        {traditional
          ? tr(
              '교사가 확인한 이름과 기준음을 입력하세요. 꺾이는 중간 높이는 연속선으로 봅니다.',
              'Use teacher-confirmed terms. Keep ornaments continuous.',
              '指導者が確認した呼び名で記録。中間の高さは連続線で表示。',
            )
          : tr(
              '같은 소절에 여러 시범을 붙이고 허용할 차이를 정하세요.',
              'Pin several interpretations to one phrase.',
              '同じ一節に複数の手本を登録。',
            )}
      </p>
      <Choose
        name={tr('스타일', 'Style', '様式')}
        value={style}
        set={pick}
        items={
          traditional
            ? ['演歌', '民謡', 'J-POP'].map((x) => [x, x])
            : styles.map((x, i) => [String(i), label(x)])
        }
      />
      <Field
        title={
          traditional
            ? tr('교사가 붙인 꾸밈음 이름', 'Teacher’s ornament name', '指導者の装飾名')
            : tr('해석과 의도', 'Interpretation', '解釈と意図')
        }
        value={name}
        set={type}
      />
      {traditional && (
        <div className="fields">
          <Num
            title={tr('기준음', 'Tonic', '基準音') + ' · ' + tonicName(key)}
            step={0.1}
            min={21}
            max={108}
            set={root}
            value={key}
          />
          <Num title={tr('마디', 'Measure', '小節')} min={1} max={9999} set={measure} value={bar} />
          <Num title={tr('박', 'Beat', '拍')} min={1} max={32} step={0.125} set={move} value={position} />
        </div>
      )}
      <Field
        title={tr('허용할 차이 · 강사 메모', 'Allowed differences · teacher note', '許容する違い・講師メモ')}
        value={freedom}
        set={edit}
      />
      {menu}
      <Trace
        lines={[guide?.frames, voice?.frames, other?.frames]}
        r={r}
        band={traditional ? [key - 0.1, key + 0.1] : undefined}
      />
      <div className="tools">
        {listen(other, r, tr('▶ 시범 확인', '▶ Check example', '▶ 手本を確認'))}
        {take && (
          <button
            disabled={traditional && !name.trim()}
            onClick={() => {
              const bounds = take.conditions?.range ?? r
              const range: Segment = [Math.max(r[0], bounds[0]), Math.min(r[1], bounds[1])]
              if (range[1] > range[0]) add({ ...details, take: take.id, range })
            }}
          >
            {tr('선택한 녹음 붙이기', 'Attach selection', '選択した録音を追加')}
          </button>
        )}
        <button
          disabled={traditional && !name.trim()}
          onClick={() => record(p, details, { role: '강사 시범', intent: '가창 표현' }, r)}
        >
          ● {tr('시범 녹음', 'Record example', '手本を録音')}
        </button>
      </div>
      {!!examples.length && (
        <Check
          title={tr('내 해석으로 부르기', 'Use my interpretation', '自分の解釈で歌う')}
          value={own}
          set={interpret}
        />
      )}
      {own && (
        <Field
          title={tr('내가 바꿔 부를 부분', 'My changes', '自分で変える部分')}
          value={personal}
          set={describe}
        />
      )}
      {examples.map((e, i) => {
        const t = c.records.find((t) => e.take === t.id)
        return (
          <div key={e.id} className="tool-line">
            <b>
              {e.text} · {span(e.range)}
            </b>
            <small>
              {e.values &&
                e.values.length >= 3 &&
                tonicName(e.values[0]) + ' · #' + e.values[1] + ' ♩ ' + e.values[2].toFixed(2)}{' '}
              {e.data}
            </small>
            <div className="tools">
              {listen(t, e.range, '▶ ' + (i + 1) + ' · ' + e.text + ' ' + secondsText(e.range[0]))}
              {t && (
                <button
                  onClick={() => {
                    p.select(e.range)
                    c.drafts.set(id + 'model', t.id)
                    choose(t.id)
                  }}
                >
                  {tr('겹치기', 'Overlay', '重ねる')}
                </button>
              )}
              <button
                disabled={!t}
                onClick={() => {
                  c.drafts.set(id + 'model', e.take!)
                  record(
                    p,
                    {
                      link: e.id,
                      text: e.text + (own && personal.trim() ? ' → ' + personal.trim() : ''),
                      values: e.values && [...e.values],
                      tag: own ? tr('내 해석', 'My version', '自分の解釈') : tr('모방', 'Imitate', '模倣'),
                      data: e.data,
                    },
                    { instruction: own ? personal.trim() || e.text : e.text, intent: '가창 표현' },
                    e.range,
                  )
                }}
              >
                ● {own ? tr('내 해석', 'My version', '自分の解釈') : tr('모방', 'Imitate', '模倣')}
              </button>
              <button onClick={() => amend(s, e)}>{tr('떼기', 'Detach', '解除')}</button>
            </div>
          </div>
        )
      })}
      <History p={p} rows={here.filter((v) => !!v.link)}>
        {(e) => (
          <small>
            {e.values &&
              e.values.length >= 3 &&
              tonicName(e.values[0]) + ' · #' + e.values[1] + ' ♩ ' + e.values[2].toFixed(2)}{' '}
            {e.data}
          </small>
        )}
      </History>
      <div className="tools">
        {go('N051')}
        {go('E03')}
      </div>
    </>
  )
}
const words = (s: string) =>
  s
    .split(/[,、，]/)
    .map((x) => x.trim())
    .filter(Boolean)
function Quiz(p: ToolProps) {
  const { b, c, listen, go, logs, add } = context(p)
  const tags = (e: LogItem) => words(e.tool === 'E03' ? e.text : e.text.split(' · ').slice(1).join(' · '))
  const pool = (b.entries ?? []).filter(
    (e) =>
      ((e.tool === 'E03' && e.tag === '+') || (e.tool === 'N050' && e.tag === '♫')) &&
      e.take &&
      tags(e).length &&
      e.range[1] > e.range[0] &&
      c.records.some((t) => t.id === e.take),
  )
  const choices = [...new Set(pool.flatMap(tags))]
  const [id, pick] = useState(''),
    [selected, set] = useState<string[]>([]),
    [result, show] = useState(''),
    [why, write] = useState(''),
    [heard, mark] = useState(false),
    [portion, trim] = useState<Segment>([0, 0])
  useEffect(() => {
    if (p.player.playing === '▶ X') mark(true)
  }, [p.player.playing])
  const e = pool.find((q) => q.id === id)
  const take = c.records.find((t) => e?.take === t.id)
  const evidence: Segment = e
    ? [e.range[0] + portion[0], Math.min(e.range[1], e.range[0] + portion[1])]
    : [0, 0]
  const tested = new Set(logs.map((v) => v.link))
  const [mode, filter] = useState('all')
  const available = pool.filter((x) => mode === 'all' || tested.has(x.id) === (mode === 'known'))
  const next = () => {
    const list = available.length > 1 ? available.filter((x) => x.id !== id) : available
    if (list.length) {
      const x = list[Math.floor(Math.random() * list.length)]
      pick(x.id)
      trim([0, x.range[1] - x.range[0]])
    }
    mark(false)
    set([])
    show('')
    write('')
    p.player.stop()
  }
  const answer = (skip = false) => {
    if (!e || !heard || result) return
    const score = quizScore(tags(e), selected, skip)
    const tag = score == null ? '?' : score ? '✓' : '×'
    show(tag)
    add({
      tag,
      link: e.id,
      take: e.take,
      source: e.source,
      range: evidence,
      values: [...e.range],
      key: e.key,
      tempo: e.tempo,
      text: selected.join(', '),
      data: why,
      author: tags(e).join(', '),
    })
  }
  return (
    <>
      <p>
        {tr(
          '라벨을 가리고 같은 소리에 해당하는 표현을 모두 고릅니다.',
          'Listen first, then select all terms.',
          '名前を隠して該当する技法をすべて選択。',
        )}
      </p>
      <Choose
        name={tr('예시', 'Examples', '例')}
        value={mode}
        set={(x) => {
          p.player.stop()
          filter(x)
          pick('')
          show('')
        }}
        items={['전체|All|すべて', '처음|New|初めて', '들어 본 소리|Known|復習'].map((x, i) => [
          ['all', 'new', 'known'][i],
          label(x),
        ])}
      />
      {!available.length && !e && (
        <div className="tools">
          {pool.length
            ? tr(
                '해당하는 소리가 없습니다. 전체에서 고르세요.',
                'No matches. Choose All.',
                '該当なし。「すべて」を選択。',
              )
            : tr('소리에 기법 이름을 먼저 붙여 주세요.', 'Add named examples first.', '先に技法名を登録。')}
          {go('E03')}
          {go('N050')}
        </div>
      )}
      {e && (
        <>
          <div className="tools">
            {listen(take, e.range, '▶ X')}
            {choices.map((x) => (
              <button
                key={x}
                disabled={!heard || !!result}
                aria-pressed={selected.includes(x)}
                onClick={() => set(selected.includes(x) ? selected.filter((y) => x !== y) : [...selected, x])}
              >
                {x}
              </button>
            ))}
          </div>
          {heard && !result && portion[1] > 0 && (
            <div className="fields">
              <Num
                title={tr('근거 시작 · 초', 'Evidence start · s', '根拠の開始・秒')}
                value={portion[0]}
                min={0}
                max={Math.max(0, portion[1] - 0.02)}
                step={0.01}
                set={(v) => trim([v, portion[1]])}
              />
              <Num
                title={tr('근거 끝 · 초', 'Evidence end · s', '根拠の終了・秒')}
                value={portion[1]}
                min={Math.min(portion[0] + 0.02, e.range[1] - e.range[0])}
                max={e.range[1] - e.range[0]}
                step={0.01}
                set={(v) => trim([portion[0], v])}
              />
            </div>
          )}
          {heard && listen(take, evidence, tr('▶ 근거 구간', '▶ Evidence', '▶ 根拠の区間'))}
          {result ? (
            <div className="next-match">
              <b>
                {result}　{span(evidence)}
              </b>
              <span>
                {tr('시범', 'Example', '手本')} · {tags(e).join(' + ')}
              </span>
              <span>
                {tr('내 표현', 'My words', '自分の表現')} · {selected.join(' + ') || '—'}　{why}
              </span>
              {e.data && <small>{e.data}</small>}
            </div>
          ) : (
            <>
              <Field
                title={tr('어디에서 그렇게 들렸나요?', 'What did you hear where?', 'どこでそう聞こえた？')}
                value={why}
                set={write}
              />
              <div className="tools">
                <button disabled={!heard || !selected.length} onClick={() => answer()}>
                  {tr('나란히 확인', 'Compare', '並べて確認')}
                </button>
                <button disabled={!heard} onClick={() => answer(true)}>
                  {tr('판단 보류', 'Unsure', '保留')}
                </button>
              </div>
            </>
          )}
        </>
      )}
      <div className="tools">
        {(!e || result) && !!available.length && (
          <button onClick={next}>{tr('다음 소리', 'Next sound', '次の音')}</button>
        )}
        <small>
          ✓ {logs.filter((e) => e.tag === '✓').length}　× {logs.filter((e) => e.tag === '×').length}　?{' '}
          {logs.filter((e) => e.tag === '?').length}
        </small>
      </div>
      {(!e || result) && !!logs.length && (
        <details>
          <summary>{tr('지난 답과 근거 구간', 'Past answers and excerpts', '前の回答と根拠の区間')}</summary>
          <History p={p} rows={logs}>
            {(v) => (
              <small>
                {tr('시범', 'Example', '手本')} · {v.author}　{v.data}
              </small>
            )}
          </History>
        </details>
      )}
    </>
  )
}
function Scene(p: ToolProps) {
  const { c, song, go } = context(p)
  const lines = regionCues(song.lyrics?.cues ?? [], p.r, song.duration)
  const anchor = [song.uid, c.key, c.tempo, ...p.r].join('/')
  const [index, pick] = useState(c.drafts.get('N052-line-' + anchor) ?? '0')
  const line = lines[+index] ?? lines[0]
  if (!line)
    return (
      <>
        <p>
          {tr(
            '먼저 시간이 있는 가사 줄을 고르세요.',
            'Choose a timed lyric line first.',
            '時間付きの歌詞を選んでください。',
          )}
        </p>
        <div className="tools">
          {go('JP')}
          {go('F01')}
        </div>
      </>
    )
  return (
    <>
      <Choose
        name={tr('문장', 'Line', '台詞の行')}
        items={lines.map((o, i) => [String(i), secondsText(o.cue.t) + ' ' + (o.cue.original || o.cue.text)])}
        value={String(lines.indexOf(line))}
        set={(i) => {
          c.drafts.set('N052-line-' + anchor, i)
          pick(i)
        }}
      />
      <SceneLine key={line.cue.t} p={p} q={[line.cue.t, line.end]} anchor={anchor + '/' + line.cue.t} />
    </>
  )
}
function SceneLine({ p, q, anchor }: { p: ToolProps; q: Segment; anchor: string }) {
  const { c, b, add, here } = context(p)
  const videos = (b.entries ?? []).filter((e) => e.media && ['I07', 'I08', 'K07'].includes(e.tool))
  const rows = here.filter(
    (e) => e.range[0] === q[0] && e.tag === '◉' && e.key === c.key && e.tempo === c.tempo,
  )
  const labels = [tr('대사', 'Spoken', '台詞'), tr('노래', 'Sung', '歌')]
  const last = labels.map((_, i) =>
    rows.find((e) => e.values?.[0] === i && videos.some((v) => v.id === e.link)),
  )
  const [who, set] = useState(c.drafts.get('N052-who-' + anchor) ?? ''),
    [move, act] = useState(c.drafts.get('N052-move-' + anchor) ?? ''),
    [note, write] = useState('')
  const [pair, choose] = useState(last.map((x) => x?.link ?? '')),
    [side, flip] = useState(last[1] && !last[0] ? 1 : 0)
  const chosen = videos.find((x) => x.id === pair[side])
  const file = useBlob(c.profile, chosen?.media)
  const player = useRef<HTMLVideoElement>(null),
    pending = useRef<{ id: string; t: number } | undefined>(undefined),
    positions = useRef(new Map<string, number>())
  const seek = (v: HTMLVideoElement, t: number, play = false) => {
    v.currentTime = clamp(t, 0, Number.isFinite(v.duration) ? v.duration : t)
    if (play)
      void v.play().catch((err) => {
        if (player.current === v && err?.name !== 'AbortError') p.s.error(err)
      })
  }
  const select = (i: number, id = pair[i], t?: number) => {
    const v = player.current
    if (chosen && v) {
      positions.current.set(chosen.id, v.currentTime)
      v.pause()
    }
    pending.current = undefined
    if (id !== pair[i]) choose(pair.map((v, k) => (i === k ? id : v)))
    flip(i)
    if (t != null) {
      if (chosen?.id === id && v && v.readyState >= 1) seek(v, t, true)
      else pending.current = { id, t }
    }
  }
  const open = (id: string) => {
    c.drafts.set('N052-who-' + anchor, who)
    c.drafts.set('N052-move-' + anchor, move)
    c.drafts.set('N052-back-' + id, [p.s.song.uid, c.key, c.tempo, ...p.r].join('/'))
    c.browse(id)
  }
  return (
    <>
      <div className="fields">
        <Field title={tr('말을 건넬 상대', 'Addressed to', '相手')} value={who} set={set} />
        <Field title={tr('동작과 감정 변화', 'Action and intention', '動きと感情')} value={move} set={act} />
      </div>
      <div className="tools">
        {['I07', 'K07'].map((id) => (
          <button key={id} onClick={() => open(id)}>
            {title(id)} →
          </button>
        ))}
      </div>
      {videos.length > 0 && (
        <div className="fields">
          {labels.map((name, i) => (
            <Choose
              key={i}
              name={name}
              value={pair[i]}
              items={[
                ['', tr('영상 선택', 'Select video', '映像を選択')],
                ...videos.map(
                  (e) => [e.id, e.text + ' · ' + new Date(e.at).toLocaleString()] as [string, string],
                ),
              ]}
              set={(x) => select(i, x)}
            />
          ))}
        </div>
      )}
      <div className="tools">
        {pair.map(
          (x, i) =>
            x && (
              <button key={i} aria-pressed={side === i} onClick={() => select(i)}>
                {labels[i]}
              </button>
            ),
        )}
      </div>
      {file && (
        <video
          key={file.url}
          aria-label={labels[side]}
          src={file.url}
          controls
          playsInline
          ref={player}
          onLoadedMetadata={(e) => {
            if (!chosen || e.currentTarget !== player.current) return
            const jump = pending.current?.id === chosen.id ? pending.current : undefined
            pending.current = undefined
            const time =
              jump?.t ?? positions.current.get(chosen.id) ?? last.find((r) => r?.link === chosen.id)?.value
            if (time != null) seek(e.currentTarget, time, !!jump)
          }}
        />
      )}
      <small>
        {tr(
          '선택한 시각과 설명만 이 줄에 연결합니다. 표정이나 시선을 채점하지 않습니다.',
          'Attach only the chosen moment and note. No expression scoring.',
          '選んだ時刻と説明を記録。目線や表情の採点はしません。',
        )}
      </small>
      <button
        disabled={(!who.trim() && !move.trim()) || (!!chosen && !file)}
        onClick={() =>
          add({
            tag: '◉',
            text: [who.trim(), move.trim()].filter(Boolean).join(' → '),
            range: q,
            value: player.current?.currentTime,
            link: chosen?.id,
            values: [side],
            take: undefined,
          })
        }
      >
        {tr('지금 장면 표시', 'Mark this moment', '今の場面を記録')}
      </button>
      <Field
        title={tr('질문 또는 강사 응답', 'Question or teacher reply', '質問・講師の返答')}
        value={note}
        set={write}
      />
      {rows.map((e) => (
        <div key={e.id} className="tool-line">
          <strong>
            {e.link ? labels[e.values?.[0] ?? 0] : ''}　{e.text}
          </strong>
          <div className="tools">
            {videos.some((v) => v.id === e.link) && (
              <button onClick={() => select(e.values?.[0] === 1 ? 1 : 0, e.link, e.value ?? 0)}>
                ▶ {secondsText(e.value)}
              </button>
            )}
            <button
              onClick={() => {
                add({
                  link: e.id,
                  tag: '↳',
                  range: q,
                  text: note,
                  author: b.teacher ? 'teacher' : 'self',
                  take: undefined,
                })
                write('')
              }}
              disabled={!note.trim()}
            >
              {tr('답장', 'Reply', '返信')}
            </button>
            <button disabled={here.some((v) => v.link === e.id)} onClick={() => amend(p.s, e)}>
              {tr('표시 삭제', 'Remove mark', '印を削除')}
            </button>
          </div>
          {here
            .filter((v) => v.link === e.id)
            .map((v) => (
              <small key={v.id}>
                {v.author === 'teacher' ? tr('강사', 'Teacher', '講師') : tr('나', 'Me', '自分')} · {v.text}
                <Command
                  symbol="delete"
                  label={tr('답장 삭제', 'Remove reply', '返信を削除')}
                  onClick={() => amend(p.s, v)}
                />
              </small>
            ))}
        </div>
      ))}
    </>
  )
}
export default function Expression(p: ToolProps) {
  const Panel = (
    {
      N043: Candidates,
      N044: OneNote,
      N045: OneNote,
      N046: Dynamics,
      N047: Release,
      N048: Runs,
      N049: Models,
      N050: Models,
      N051: Quiz,
      N052: Scene,
    } as Record<string, (p: ToolProps) => React.ReactNode>
  )[p.id]
  return <Panel key={p.r.join('-')} {...p} />
}
