import { Command } from '../../Command.tsx'
import { useEffect, useMemo, useState } from 'react'
import { SR, midi, seconds, noteName, clamp, type Segment, type Track } from '../../audio/core.ts'
import { read } from '../../history.ts'
import { wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { Check, Num } from '../fields.tsx'
import { tr, label } from '../tools/catalog.ts'
import { context, cut, span, signed, needVoice, Choose, History, type ToolProps } from '../tools/shared.tsx'
import { amend } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { passages } from '../notes.ts'
import { excerpt } from '../listening.ts'
import { Editor } from '../Comp.tsx'
import { isModel } from '../book.ts'
import { replaceCut, assemble, type Playlist } from '../comp.ts'
import { corrected } from '../analysis.ts'
import { criteriaAtTempo, standard } from '../criteria.ts'
import { Plot, useRecording, overlap } from './UI.tsx'
import { pins } from './expression.ts'
import {
  transitions,
  safePunch,
  perNote,
  correspondences,
  matchTime,
  alignMap,
  elastic,
  noiseRanges,
  reduceNoise,
  mixAudit,
  loopRange,
  barLoop,
  type MatchPoint,
} from './production.ts'
const preview = () =>
  tr(
    '가상 청취본 · 평가와 원본에는 반영되지 않습니다.',
    'Preview only. Original and assessment stay unchanged.',
    '試聴のみ。元の録音・評価は維持。',
  )
const short = (p: ToolProps) => (
  <button onClick={() => p.select([p.r[0], Math.min(p.r[1], p.r[0] + 8)])}>
    {tr('첫 8초로 좁히기', 'Use first 8 s', '先頭8秒に絞る')}
  </button>
)
function Punch(p: ToolProps) {
  const { s, r } = p,
    { song, c, take, here, voice, listen, go } = context(p)
  const [side, select] = useState(0),
    [before, move] = useState(r[0]),
    [after, end] = useState(r[1])
  const [joined, store] = useState<{ samples: Float32Array; after: Playlist; previous?: Playlist }>()
  const [busy, work] = useState(false)
  useEffect(() => {
    move(r[0])
    end(r[1])
    store(undefined)
  }, [...r, take])
  if (!voice || !take) return needVoice()
  const prior = here.find((e) => e.take === take.id && e.link && e.values?.length === 4)
  const parent = c.related.find((e) => e.id === prior?.link)
  const existing = c.book.comps?.find(
    (x) => x.source === take.source && x.key === c.key && x.tempo === c.tempo,
  )
  const replaceList = (next?: Playlist) =>
    c.update({ comps: [...(next ? [next] : []), ...(c.book.comps ?? []).filter((x) => x !== existing)] })
  const point = side ? after : before
  const limits: Segment = side
    ? [before + 0.05, Math.min(s.duration, voice.start + voice.samples.length / SR)]
    : [voice.start, after - 0.05]
  const edges = safePunch(voice, song.lyrics?.cues ?? [], point, limits)
  const q: Segment = [before, after]
  const stitch = async () => {
    if (!parent?.conditions || !take.conditions || !take.source) return
    if (busy || isModel(parent) || isModel(take) || parent.conditions.mixed || take.conditions.mixed) return
    const profile = c.profile
    p.player.stop()
    work(true)
    try {
      const owned = c.related.filter((r) => !isModel(r) && !r.conditions?.mixed)
      const base = existing?.cuts.length
        ? existing.cuts
        : [{ take: parent.id, range: parent.conditions.range }]
      const cuts = replaceCut(base, take.conditions.range, take.id)
      const fade = existing?.fade ?? { ms: 8, balance: 50, margin: 0.32 }
      const result = await assemble(
        cuts,
        async (id) => {
          if (profile !== c.profile || !owned.some((r) => r.id === id))
            throw Error('해당 녹음을 찾지 못했습니다.')
          const voice = (await read(id))?.student
          if (!voice) throw Error('녹음 정보를 다시 확인하세요.')
          return voice
        },
        fade.ms,
        fade.balance / 100,
      )
      if (
        take !== s.current ||
        profile !== c.profile ||
        c.tool !== p.id ||
        s.modal !== 'coach' ||
        c.book.comps?.find((x) => x.source === take.source && x.key === c.key && x.tempo === c.tempo) !==
          existing
      )
        return
      const next = { source: take.source, key: c.key, tempo: c.tempo, cuts, fade }
      if (replaceList(next)) store({ samples: result.samples, after: next, previous: existing })
    } finally {
      work(false)
    }
  }
  return (
    <>
      <p>
        {tr(
          '발음 시각과 계획한 숨표를 기준으로 교체선 앞뒤를 듣습니다. 실제 절단점은 직접 선택하세요.',
          'Listen around pronunciation and planned breaths. Choose the cut by ear.',
          '発音と予定ブレスを見て、前後を聴いて境界を選択。',
        )}
      </p>
      {parent && prior?.values && (
        <div className="next-match">
          <small>
            {tr('요청', 'Requested', '指定')} {span([prior.values[0], prior.values[1]])}　
            {tr('선택한 교체선', 'Chosen edges', '選択した境界')} {span([prior.values[2], prior.values[3]])}　
            {tr('실제 녹음', 'Recorded', '実録音')} {span(prior.range)}
          </small>
          <div className="tools">
            {listen(parent, cut(prior.range), '▶ A')}
            {listen(voice, prior.range, '▶ B')}
            {joined && joined.after === existing ? (
              <>
                {listen(joined.samples, prior.range, '▶ A+B')}
                <button
                  onClick={() => {
                    p.player.stop()
                    if (replaceList(joined.previous)) store(undefined)
                  }}
                >
                  {tr('이번 교체 취소', 'Undo this punch', 'この差し替えを戻す')}
                </button>
              </>
            ) : (
              <button
                disabled={
                  busy ||
                  isModel(parent) ||
                  isModel(take) ||
                  parent.conditions?.mixed ||
                  take.conditions?.mixed
                }
                onClick={() => void stitch().catch(s.error)}
              >
                {existing?.cuts.length
                  ? tr(
                      '기존 조합에 이 구간만 교체',
                      'Replace only this span in the comp',
                      '既存のコンプのこの区間だけ差し替え',
                    )
                  : tr('이전 녹음에 조합', 'Comp into previous take', '前の録音と結合')}
              </button>
            )}
            {go('N086')}
          </div>
        </div>
      )}
      <Choose
        name={tr('교체선', 'Edge', '境界')}
        items={[
          ['0', tr('시작', 'Start', '開始')],
          ['1', tr('끝', 'End', '終了')],
        ]}
        value={String(side)}
        set={(i) => select(+i)}
      />
      <small>
        {edges.hit.length
          ? edges.hit
              .map(
                (v) =>
                  v.text +
                  ' · ' +
                  (v.kind === 'pause' ? tr('쉼 후보', 'Pause', '休止候補') : tr('자음', 'Consonant', '子音')),
              )
              .join(' · ')
          : tr('확인된 경계 겹침 없음', 'No marked overlap', '既知の重なりなし')}
      </small>
      <Num
        title={tr('교체 시각 (초)', 'Cut time (s)', '境界 (秒)')}
        value={point}
        step={0.001}
        min={limits[0]}
        max={limits[1]}
        set={side ? end : move}
      />
      {[edges.earlier, edges.later].map((t, i) => (
        <div className="tools" key={i}>
          {listen(
            voice,
            side ? [Math.max(voice.start, t - 0.7), t] : [t, t + 0.7],
            (i ? '▶ B ' : '▶ A ') + seconds(t, true),
          )}
          <button onClick={() => (side ? end : move)(t)}>
            {i ? tr('뒤 지점 선택', 'Use later', '後を選択') : tr('앞 지점 선택', 'Use earlier', '前を選択')}
          </button>
        </div>
      ))}
      <small>
        {tr('처음 선택', 'Requested', '最初の指定')} {span(r)} → {tr('교체', 'Replace', '置換')} {span(q)}
      </small>
      <div className="tools">
        {listen(voice, cut(q), '▶ ' + span(q))}
        <button
          disabled={
            s.free ||
            before < voice.start ||
            after > voice.start + voice.samples.length / SR + 0.01 ||
            after - before < 0.2
          }
          onClick={() =>
            record(p, { tag: '↔', values: [...r, ...q], link: take.id }, { punch: voice, preRoll: 2 }, q)
          }
        >
          ● {tr('두 박 전부터 듣고 교체', 'Hear two beats, punch in', '2拍前から聴いて差替')}
        </button>
        {go('F04')}
      </div>
    </>
  )
}
function OneVoice({ p }: { p: ToolProps }) {
  return (
    <>
      <p>
        {tr(
          '여러 목소리가 섞인 녹음입니다. 한 사람의 녹음을 열어 주세요.',
          'Open a solo recording to work with one voice.',
          '声が混在しています。独唱録音を開いてください。',
        )}
      </p>
      {context(p).go('A06')}
    </>
  )
}
function Tune(p: ToolProps) {
  const { r, s } = p,
    { voice, guide, song, take, c, b, listen, go, add, here } = context(p)
  const [index, pick] = useState(0),
    [mix, move] = useState(50),
    [ignored, change] = useState<number[]>([]),
    [delta, set] = useState(0)
  const tuning = take?.conditions?.a4 ?? s.prefs.a4
  const edited = useMemo(
    () => voice && { ...voice, frames: corrected(voice.frames, take?.edits ?? [], false, tuning) },
    [voice, take?.edits, tuning],
  )
  const target = useMemo(
    () => guide && corrected(guide.frames, take?.edits ?? [], true, tuning),
    [guide, take?.edits, tuning],
  )
  const notes = useMemo(
    () =>
      passages(target ?? edited?.frames ?? [], r).map((n) => {
        // passages measures physical pitch in MIDI coordinates referenced to A4=440.
        const pitch = n.pitch + midi(440, tuning) - 69
        return { ...n, pitch: target ? pitch : Math.round(pitch) }
      }),
    [target, edited, ...r, tuning],
  )
  const n = notes[index] ?? notes[0]
  const spec = b.criteria?.[song.uid ?? ''] ?? take?.conditions?.criteria ?? standard
  const list = useMemo(() => {
    if (!edited || !n) return []
    const q: Segment = [n.start, n.end]
    const { expression = [], vibrato } = criteriaAtTempo(spec, c.tempo)
    const confirmed = expression.filter((e) => overlap(q, e.range))
    const names = { rise: 'しゃくり', turn: 'こぶし', fall: 'フォール' }
    const estimated = pins(edited.frames, target ?? [], q).filter(
      (v) => !confirmed.some((e) => v.type === e.type && overlap(e.range, v.range)),
    )
    return [
      ...transitions(edited, song.lyrics?.cues ?? [], q),
      ...confirmed.map((v) => ({ range: v.range, text: 'A05 · ' + names[v.type] })),
      ...(vibrato && overlap(q, vibrato)
        ? [{ range: vibrato, text: 'A05 · ' + tr('비브라토', 'Vibrato', 'ビブラート') }]
        : []),
      ...estimated.map((v) => ({
        range: v.range,
        text: tr('후보', 'Estimate', '候補') + ' · ' + names[v.type],
      })),
    ]
  }, [n, song, edited, target, spec, c.tempo])
  useEffect(() => {
    pick(0)
    set(0)
  }, [...r, voice])
  useEffect(() => change([]), [list])
  useEffect(() => p.player.stop(), [list, mix, delta, ignored])
  const focus: Segment = n ? [Math.max(0, n.start - 0.25), Math.min(s.duration, n.end + 0.45)] : r
  const protectedRanges = list.filter((_, i) => !ignored.includes(i)).map((e) => e.range)
  const clip = useMemo(
    () =>
      edited && n && focus[1] - focus[0] <= 20 && !take?.conditions?.mixed
        ? perNote(edited, focus, [n.start, n.end], n.pitch + delta / 100, tuning, mix / 100, protectedRanges)
        : undefined,
    [edited, n, mix, delta, list, ignored, tuning, take?.conditions?.mixed, ...focus],
  )
  if (!voice) return needVoice()
  if (take?.conditions?.mixed) return <OneVoice p={p} />
  if (!n)
    return (
      <>
        {tr('안정된 음을 선택하세요.', 'Choose a sustained note.', '安定音を選択。')}
        {go('A06')}
      </>
    )
  return (
    <>
      <p>
        {preview()}{' '}
        {tr(
          '시작과 끝을 보존하고 한 음의 가운데만 이동합니다.',
          'Keep both edges and shift one note centre.',
          '一音の中央のみ移動し、前後は保持。',
        )}
      </p>
      <Choose
        name={
          (guide
            ? '♪ ' + tr('목표음', 'Target', '目標音')
            : tr('가까운 반음', 'Nearest semitone', '最寄りの半音')) +
          ' · A4 ' +
          tuning +
          ' Hz'
        }
        items={notes.map((v, i) => [String(i), noteName(v.pitch) + ' · ' + span([v.start, v.end])])}
        value={String(notes[index] ? index : 0)}
        set={(v) => {
          pick(+v)
          change([])
          set(0)
        }}
      />
      <Num
        title={tr('목표에서 추가 이동 (ct)', 'Extra cents from target', '目標からの移動 (ct)')}
        min={-400}
        max={400}
        value={delta}
        set={set}
      />
      {list.map((v, i) => (
        <Check
          key={i}
          title={tr('보호', 'Protect', '保護') + ' · ' + v.text + ' · ' + span(v.range)}
          value={!ignored.includes(i)}
          set={(keep) => change(keep ? ignored.filter((x) => x !== i) : [...ignored, i])}
        />
      ))}
      <div className="tools">
        {[0, 25, 50, 100].map((n) => (
          <button
            key={n}
            aria-pressed={mix === n}
            onClick={() => {
              p.player.stop()
              move(n)
            }}
          >
            {n}%
          </button>
        ))}
      </div>
      {!clip ? (
        short(p)
      ) : (
        <>
          <small>
            {take?.edits?.length ? tr('편집 반영', 'Edits applied', '編集反映') + ' · ' : ''}
            {signed(clip.amount * 100, ' ct')} · {clip.evidence} {tr('표본', 'frames', 'フレーム')}
          </small>
          {(mix === 100 || Math.abs(clip.amount) >= 1) && (
            <p>
              {tr(
                '크게 옮기면 음색이 달라질 수 있습니다.',
                'Strong shifts may change tone color.',
                '大きな移動では音色が変化することがあります。',
              )}
            </p>
          )}
          {!clip.changed && (
            <small>{tr('이동 없음 · 원음 재생', 'No shift · original playback', '移動なし・原音再生')}</small>
          )}
          <div className="tools">
            {listen(clip.x, focus, '▶ A')}
            {listen(clip.y, focus, '▶ B ' + mix + '%')}
            <button
              onClick={() =>
                add({
                  tag: noteName(n.pitch),
                  text: signed(clip.amount * 100, ' ct'),
                  range: [n.start, n.end],
                  values: [mix, delta, tuning],
                  data: JSON.stringify({ goal: n.pitch, protectedRanges, frames: clip.evidence }),
                })
              }
            >
              {tr('청취 조건 기록', 'Log preview settings', '試聴条件を記録')}
            </button>
          </div>
        </>
      )}
      <History p={p} rows={here.slice(0, 4)} />
    </>
  )
}
function Double(p: ToolProps) {
  const { r } = p,
    { c, song, take, voice, listen, go } = context(p)
  const chosen = useRecording(
    p,
    '',
    c.overlapping(r).filter((x) => x.id !== take?.id && !x.conditions?.mixed),
  )
  const [strength, move] = useState(50),
    [locked, lock] = useState<string[]>([]),
    [kept, keep] = useState<string[]>([]),
    [manual, write] = useState<MatchPoint[]>([]),
    [excluded, exclude] = useState<string[]>([]),
    [src, from] = useState(r[0] + 0.25),
    [dest, to] = useState(r[0] + 0.3)
  const other = chosen.other
  useEffect(() => {
    lock([])
    keep([])
    write([])
    exclude([])
    from(r[0] + Math.min(0.25, (r[1] - r[0]) / 2))
    to(r[0] + Math.min(0.3, (r[1] - r[0]) / 2))
  }, [chosen.id, ...r])
  const points = useMemo(
    () =>
      [
        ...(other && voice
          ? correspondences(voice, other, song.lyrics?.cues ?? [], r, chosen.cues ?? [])
          : []),
        ...manual,
      ].sort((a, b) => a.source - b.source),
    [manual, voice, other, song, chosen.cues, ...r],
  )
  const active = points.filter((e) => !excluded.includes(e.id))
  const map = alignMap(active, strength / 100, locked, kept, r)
  useEffect(() => p.player.stop(), [points, excluded, strength, locked, kept, src, dest])
  if (!voice) return needVoice()
  if (take?.conditions?.mixed) return <OneVoice p={p} />
  if (r[1] - r[0] > 20) return short(p)
  const play = (aligned: boolean) => {
    if (!other || (aligned && !map)) return
    const x = excerpt(voice, r),
      y = excerpt(other, r)
    if (x && y) p.player.play(aligned ? 'A+B′' : 'A+B', [x, aligned && map ? elastic(y, r[0], map) : y], r)
  }
  return (
    <>
      {chosen.menu}
      <p>
        {preview()}{' '}
        {tr(
          '유지한 발음은 원래 위치에 두고, 잠근 자음은 100% 맞춥니다. 대응점이 없으면 소리를 듣고 직접 찍으세요.',
          'Preserved sounds stay put. Lock consonants to align fully. Add pairs by ear if needed.',
          '維持した発音は固定し、ロックした子音は完全に合わせます。対応点は手動追加できます。',
        )}
      </p>
      {!other && go('I02')}
      {other && (
        <>
          <div className="fields">
            <Num title="B (s)" value={clamp(src, ...r)} min={r[0]} max={r[1]} step={0.001} set={from} />
            <Num title="A (s)" value={clamp(dest, ...r)} min={r[0]} max={r[1]} step={0.001} set={to} />
          </div>
          <div className="tools">
            {listen(other, cut([src, src + 0.01]), '▶ B')}
            {listen(voice, cut([dest, dest + 0.01]), '▶ A')}
            <button
              disabled={Math.min(src, dest) <= r[0] || Math.max(src, dest) >= r[1]}
              onClick={() =>
                write([
                  ...manual,
                  { id: crypto.randomUUID(), source: src, target: dest, kind: 'end', word: '✎' },
                ])
              }
            >
              + B → A
            </button>
          </div>
          {points.map((v) => (
            <div key={v.id} className="tool-line">
              <b>
                {v.word} ·{' '}
                {v.kind === 'start'
                  ? tr('자음', 'Consonant', '子音')
                  : v.kind === 'end'
                    ? tr('말끝', 'Ending', '語尾')
                    : tr('모음', 'Vowel', '母音')}{' '}
                · {signed((v.source - v.target) * 1000, ' ms')}
                {!excluded.includes(v.id) && (
                  <> → {signed((matchTime(v, strength / 100, locked, kept) - v.target) * 1000, ' ms')}</>
                )}
              </b>
              <Choose
                name={'B ' + seconds(v.source, true) + ' → A ' + seconds(v.target, true)}
                value={
                  excluded.includes(v.id)
                    ? 'omit'
                    : locked.includes(v.id)
                      ? 'lock'
                      : kept.includes(v.id)
                        ? 'keep'
                        : 'auto'
                }
                items={[
                  ['auto', tr('일부 맞춤', 'Partial', '部分調整')],
                  ['lock', tr('잠금', 'Lock', '固定')],
                  ['keep', tr('그대로 유지', 'Keep timing', '原位置')],
                  ['omit', tr('대응점 제외', 'Ignore pair', '対応点を除外')],
                ]}
                set={(key) => {
                  exclude([...excluded.filter((i) => i !== v.id), ...(key === 'omit' ? [v.id] : [])])
                  lock([...locked.filter((i) => i !== v.id), ...(key === 'lock' ? [v.id] : [])])
                  keep([...kept.filter((i) => i !== v.id), ...(key === 'keep' ? [v.id] : [])])
                }}
              />
              {manual.includes(v) && (
                <button onClick={() => write(manual.filter((x) => x !== v))}>
                  {tr('직접 찍은 점 삭제', 'Remove manual pair', '追加点を削除')}
                </button>
              )}
            </div>
          ))}
          <Num
            title={tr('정렬 강도 (%)', 'Alignment (%)', '整列量 (%)')}
            min={0}
            max={100}
            value={strength}
            set={move}
          />
          {!map && (
            <p>
              {tr(
                '시각이 겹치거나 뒤집혔습니다. 대응점을 조정하세요.',
                'Coincident or crossed anchors. Adjust the pairs.',
                '時刻が重複または逆転しています。',
              )}
            </p>
          )}
          <div className="tools">
            <button onClick={() => play(false)}>▶ A+B</button>
            <button disabled={!map || !active.length} onClick={() => play(true)}>
              ▶ A+B′
            </button>
          </div>
        </>
      )}
    </>
  )
}

function DeEss(p: ToolProps) {
  const { s, r } = p,
    { voice, song, take, listen } = context(p)
  const [omitted, skip] = useState<number[]>([]),
    [reduce, amt] = useState(6),
    [mode, choose] = useState('both')
  const cues = song.lyrics?.cues
  const voiceClip = useMemo(() => (voice && r[1] - r[0] <= 30 ? excerpt(voice, r) : undefined), [voice, ...r])
  const rows = useMemo(
    () =>
      voice && voiceClip ? noiseRanges(voice, cues ?? [], r, take?.conditions?.gate ?? s.prefs.gate) : [],
    [voice, cues, voiceClip, take?.conditions?.gate, s.prefs.gate],
  )
  useEffect(() => skip([]), [rows])
  const active = rows.map((v, i) => (mode === 'both' || mode === v.kind ? i : -1))
  const result = useMemo(
    () =>
      voiceClip &&
      reduceNoise(
        voiceClip,
        r[0],
        rows,
        rows.map((_, i) => i).filter((i) => omitted.includes(i) || active[i] < 0),
        reduce,
      ),
    [voiceClip, omitted, rows, mode, reduce],
  )
  useEffect(() => p.player.stop(), [result])
  if (!voice) return needVoice()
  if (take?.conditions?.mixed) return <OneVoice p={p} />
  if (!voiceClip || !result)
    return r[1] - r[0] > 30 ? (
      short(p)
    ) : (
      <button
        onClick={() =>
          p.select([voice.start, Math.min(voice.start + 8, voice.start + voice.samples.length / SR)])
        }
      >
        {tr('녹음한 부분 선택', 'Select recorded section', '録音部分を選択')}
      </button>
    )
  const delta = { ...voice, start: r[0], samples: result.delta }
  const total = active.filter((i) => i >= 0 && !omitted.includes(i) && reduce).length
  return (
    <>
      <p>
        {preview()}{' '}
        {tr(
          '무성 구간의 4.6 kHz 이상 에너지 비율로 나눈 후보입니다. 먼저 차이 신호를 듣고 남길 자음을 보호하세요.',
          'Candidates use high-frequency energy above 4.6 kHz on unvoiced frames. Listen to the difference first.',
          '無声区間の4.6 kHz以上の比率から候補を提示。差分を確認し子音を保護。',
        )}
      </p>
      <Choose
        name={tr('줄일 후보', 'Attenuate', '弱める候補')}
        value={mode}
        set={choose}
        items={[
          ['breath', tr('숨 후보', 'Breath', '息候補')],
          ['ess', tr('치찰음 후보', 'Sibilance', '歯擦音候補')],
          ['both', tr('둘 다', 'Both', '両方')],
        ]}
      />
      <Num title={tr('감소 (dB)', 'Reduction (dB)', '減衰 (dB)')} min={0} max={18} value={reduce} set={amt} />
      <small role="status">
        {tr('감소할 구간', 'Attenuated regions', '減衰区間')} {total} / {rows.length}
        {!total ? ' · ' + tr('원음 유지', 'Original unchanged', '原音維持') : ''}
      </small>
      <div className="tools">
        {listen(voiceClip, r, '▶ ' + tr('원음', 'Original', '原音'))}
        {total > 0 && listen(result.delta, r, '▶ Δ ' + tr('차이만', 'Difference', '差分のみ'))}
        {listen(result.y, r, '▶ ' + tr('청취본', 'Preview', '試聴版'))}
      </div>
      {!rows.length && (
        <p>
          {tr(
            '이 구간에서 확인할 후보가 없습니다.',
            'No candidates in the selection.',
            'この区間には候補なし。',
          )}
        </p>
      )}
      {[...new Set(rows.map((e) => e.word))].map((word) => {
        const indexes = rows.flatMap((v, i) => (v.word === word ? [i] : []))
        return (
          <div key={word} className="tool-line">
            <Check
              title={
                (cues?.[word]?.original || cues?.[word]?.text || '—') +
                ' · ' +
                tr('모두 보호', 'Protect word', 'まとめて保護')
              }
              value={indexes.every((k) => omitted.includes(k))}
              set={(v) =>
                skip(v ? [...new Set([...omitted, ...indexes])] : omitted.filter((k) => !indexes.includes(k)))
              }
            />
            {indexes.map((i) => (
              <div key={i} className="tools">
                <Check
                  title={
                    rows[i].kind === 'ess'
                      ? tr('치찰음 보호', 'Keep sibilant', '歯擦音を保護')
                      : tr('숨 보호', 'Keep breath', '息を保護')
                  }
                  value={omitted.includes(i)}
                  set={(v) => skip(v ? [...omitted, i] : omitted.filter((x) => x !== i))}
                />
                {listen(voice, cut(rows[i].range, 0.06), '▶ ' + span(rows[i].range))}
                {reduce > 0 &&
                  !omitted.includes(i) &&
                  active[i] >= 0 &&
                  listen(delta, cut(rows[i].range, 0.06), '▶ Δ ' + span(rows[i].range))}
              </div>
            ))}
          </div>
        )
      })}
    </>
  )
}
function Mix(p: ToolProps) {
  const { s } = p,
    { voice, song, take, go, listen } = context(p)
  const [levels, set] = useState({ ...s.mix }),
    [guide, include] = useState(false)
  const levelsNow = { ...levels, guide: guide ? levels.guide : 0 }
  const result = useMemo(
    () => (voice ? mixAudit(song, levelsNow, s.offset) : undefined),
    [voice, song, levels, guide, s.offset],
  )
  useEffect(() => p.player.stop(), [result])
  if (!voice || !result) return needVoice()
  const q: Segment = [voice.start, voice.start + voice.samples.length / SR]
  const track = { ...voice, samples: result.mix }
  const loudTitle = tr('가장 큰 순간', 'Loudest', '最大ピーク')
  const check = (v: typeof result.loud, name: string) => {
    if (!v) return null
    const word = song.lyrics?.cues?.filter((x) => x.t <= v.range[0]).at(-1)
    const id = name === loudTitle ? '①' : '②'
    return (
      <div className="tool-line">
        <b>
          {id} {name} {word ? ' · ' + (word.original || word.text) : ''}
        </b>
        <small>
          {v.level.toFixed(1)} dBFS · peak {v.peak.toFixed(1)} dBFS · Δ {signed(v.contrast, ' dB')}
        </small>
        <div className="tools">
          {listen(track, cut(v.range, 0.4), '▶ ' + id + ' ' + span(v.range))}
          {listen(voice, cut(v.range, 0.4), '▶ ' + id + ' ' + tr('보컬만', 'Vocal', '声のみ'))}
        </div>
      </div>
    )
  }
  return (
    <>
      <p>
        {tr(
          '내보낼 녹음 전체의 125 ms RMS와 샘플 피크입니다. Δ는 보컬−반주 RMS입니다. 여기서 바꾼 크기는 녹음 분석에 쓰지 않습니다.',
          'Full export · 125 ms RMS and sample peaks. Δ compares voice and accompaniment RMS. Local gains do not affect analysis.',
          '出力全体の125 ms RMSと標本ピーク。Δは声−伴奏RMS。ここでの変更は分析に使いません。',
        )}
      </p>
      <div className="fields">
        {(['student', 'backing', 'guide'] as const).map((k, i) =>
          (k === 'backing' && !song.backing) || (k === 'guide' && !song.guide) ? null : (
            <Num
              key={k}
              title={label(['내 보컬|Voice|自分', '반주|Backing|伴奏', '가이드|Guide|ガイド'][i]) + ' %'}
              min={0}
              max={200}
              value={Math.round(levels[k] * 100)}
              set={(n) => set({ ...levels, [k]: n / 100 })}
            />
          ),
        )}
      </div>
      {song.guide && (
        <Check title={tr('가이드 포함', 'Include guide', 'ガイドを含める')} value={guide} set={include} />
      )}
      <Plot
        lines={['level', 'peak'].map((k) =>
          result.blocks.map((x) => ({ t: x.range[0], y: k === 'level' ? x.level : x.peak })),
        )}
        range={q}
        bounds={[-80, 0]}
        gap={0.13}
        unit=""
        description="RMS / peak"
      />
      <small>
        RMS ・ peak　−80 – 0 dBFS ·{' '}
        {tr(
          '피크가 0 dBFS를 넘으면 믹스 전체를 그만큼 낮춥니다.',
          'The full mix is scaled down if its peak exceeds 0 dBFS.',
          'ピークが0 dBFSを超える場合のみ全体を下げます。',
        )}
      </small>
      {song.backing && (
        <Plot
          lines={[result.blocks.map((x) => ({ t: x.range[0], y: x.contrast ?? NaN }))]}
          gap={0.13}
          range={q}
          description="Voice − backing · dB"
        />
      )}
      {result.buried && <small>Δ · {tr('보컬 − 반주', 'Vocal − backing', '声 − 伴奏')} (dB)</small>}
      {check(result.loud, loudTitle)}
      {result.buried && check(result.buried, tr('묻힐 수 있는 순간', 'Possible masking', '埋もれ候補'))}
      <div className="tools">
        {listen(track, q, '▶ ' + tr('전체 믹스', 'Full mix', '全体ミックス'))}
        <button
          onClick={() =>
            void saveFile((take?.alias || song.name) + '-mix.wav', wave(result.mix), 'audio/wav').catch(
              s.error,
            )
          }
        >
          ↓ WAV
        </button>
        {go('C05')}
      </div>
    </>
  )
}
function Looper(p: ToolProps) {
  const { r, s, player } = p,
    { song, c, here, listen, voice, take } = context(p)
  const prior = here.find((x) => x.take && x.take === take?.id && x.values?.length === 4)
  const [bpm, set] = useState(clamp(prior?.values?.[0] ?? s.prefs.bpm, 40, 220)),
    [beats, length] = useState(clamp(prior?.values?.[1] ?? 4, 1, 16))
  const [name, choose] = useState('0'),
    [mix, gain] = useState(clamp(prior?.values?.[3] ?? 60, 0, 100)),
    [bed, backing] = useState(clamp(prior?.value ?? 65, 0, 100)),
    [repeats, count] = useState(4)
  const [data, load] = useState<{ key: string; tracks: Track[] }>(),
    [error, warn] = useState(false)
  const title = [
    '베이스|Bass|ベース',
    '리듬|Rhythm|リズム',
    '화음|Harmony|ハーモニー',
    '주선율|Lead|主旋律',
  ].map(label)
  const q = loopRange(r[0], beats, bpm)
  const fits = !s.free && q[1] - 0.0001 <= s.duration && q[0] >= 0 && q[1] - q[0] <= 30 && q[0] < q[1]
  const samples = Math.round(q[1] * SR) - Math.round(q[0] * SR)
  const layers = here.filter(
    (e) =>
      e.key === c.key &&
      e.tempo === c.tempo &&
      e.values?.[0] === bpm &&
      e.values?.[1] === beats &&
      e.values?.[2] === q[0] &&
      e.take &&
      c.related.some((t) => t.id === e.take && Math.round(t.seconds * SR) === samples),
  )
  const active = layers.filter((x) => !x.done)
  const revision = active.map((v) => v.take).join(',')
  useEffect(() => {
    let alive = true
    load(undefined)
    warn(false)
    const get = async () => {
      const tracks: Track[] = []
      for (const { take } of active) {
        if (!alive) return
        const track = (await read(take!)).student
        if (!track) throw Error('—')
        tracks.push(track)
      }
      if (alive) load({ key: revision, tracks })
    }
    void get().catch(() => {
      if (alive) warn(true)
    })
    return () => {
      alive = false
    }
  }, [revision, c.profile])
  const mixdown = useMemo(() => {
    if (!fits || data?.key !== revision) return
    return barLoop(
      [
        ...(song.backing
          ? [{ samples: song.backing, start: s.offset, gain: bed / 100 }]
          : song.guide
            ? [{ samples: song.guide.samples, start: song.guide.start, gain: bed / 100 }]
            : []),
        ...data.tracks.map((x) => ({ ...x, gain: mix / 100 })),
      ],
      q,
    )
  }, [song, bed, mix, data, revision, fits, ...q, s.offset])
  useEffect(() => player.stop(), [mixdown, repeats])
  const incomplete =
    prior?.values?.[0] === bpm &&
    prior?.values[1] === beats &&
    prior.values[2] === q[0] &&
    take &&
    Math.round(take.seconds * SR) < samples
  const peaks = voice && prior && active.includes(prior) && voice.frames.some((f) => f.peak >= -0.2)
  return (
    <>
      <p>
        {tr(
          '한 마디를 먼저 듣고 다음 한 마디만 녹음합니다. 중지를 누르면 녹음이 멈춥니다. 짧게 끝낸 층은 루프에 넣지 않습니다.',
          'Hear one bar, then record one. Stop at any time. Incomplete takes stay out of the loop.',
          '一小節聴いて次の一小節だけ録音。停止はいつでも可能。短い録音はループに含めません。',
        )}
      </p>
      <div className="fields">
        <Num title="BPM" min={40} max={220} value={bpm} set={set} />
        <Num
          title={tr('한 마디 박 수', 'Beats per bar', '一小節の拍数')}
          value={beats}
          set={length}
          min={1}
          max={16}
        />
        <Num
          title={tr('반복 청취', 'Playback repeats', '再生回数')}
          value={repeats}
          set={count}
          min={1}
          max={32}
        />
        <Num
          title={(song.backing ? tr('반주', 'Backing', '伴奏') : tr('가이드', 'Guide', 'ガイド')) + ' %'}
          value={bed}
          set={backing}
          min={0}
          max={100}
        />
        <Num
          title={tr('이전 층 (%)', 'Prior layers (%)', '前の層 (%)')}
          value={mix}
          set={gain}
          min={0}
          max={100}
        />
      </div>
      <strong>
        {span(q)} · {tr('사용 중인 층', 'Active layers', '有効な層')} {active.length}
      </strong>
      {!fits && (
        <p>
          {tr(
            '한 마디가 들어가는 시작점과 박 수를 고르세요.',
            'Choose an earlier start or fewer beats.',
            '収まる開始位置と拍数を選択。',
          )}
        </p>
      )}
      {incomplete && (
        <p role="status">
          {tr(
            '중간에 끝낸 녹음은 기록에만 남았습니다. 한 마디를 다시 녹음하세요.',
            'Kept the partial recording in history. Record a full bar to add a layer.',
            '途中で止めた録音は履歴にのみ保存。追加するには1小節を録り直してください。',
          )}
        </p>
      )}
      {(peaks || error) && (
        <p role="alert">
          {error
            ? tr('층을 불러오지 못했습니다.', 'Layer unavailable.', '層を読み込めません。')
            : tr(
                '입력이 포화되었습니다. 크기를 줄이고 마지막 층을 취소하거나 쉬세요.',
                'Clipped input. Lower gain, undo this layer or rest.',
                '入力飽和。レベルを下げ、最後の層を外すか休みます。',
              )}
        </p>
      )}
      {mixdown && (
        <>
          {mixdown.peak > 0.98 && (
            <small>
              {tr('겹친 피크를 낮춰 듣습니다.', 'Preview attenuated for peaks.', 'ピークを下げて再生。')}
            </small>
          )}
          <Choose
            name={tr('다음 층', 'Next layer', '次の層')}
            value={name}
            set={choose}
            items={title.map((v, i) => [String(i), v])}
          />
          <div className="tools">
            <button onClick={() => player.play('↻', [mixdown.samples], q, undefined, undefined, repeats)}>
              ▶ ×{repeats}
            </button>
            <button
              className="primary"
              onClick={() =>
                record(
                  p,
                  { tag: title[+name], values: [bpm, beats, q[0], mix], value: bed, author: 'bar' },
                  { layerLoop: mixdown.samples, intent: '레이어', silentGuide: true },
                  q,
                )
              }
            >
              ● {tr('다음 마디에 녹음', 'Record next bar', '次の小節で録音')}
            </button>
            <Command
              symbol="undo"
              label={tr('마지막 층만 취소', 'Undo last layer', '最後の層を外す')}
              disabled={!active.length}
              onClick={() => {
                player.stop()
                amend(s, active[0], { done: true })
              }}
            />
            {layers.some((v) => v.done) && (
              <button
                onClick={() =>
                  amend(
                    s,
                    [...layers].reverse().find((e) => e.done)!,
                    { done: false },
                  )
                }
              >
                {tr('취소한 층 복원', 'Restore layer', '層を復元')}
              </button>
            )}
            <button
              disabled={!active.length}
              onClick={() =>
                void saveFile('Stvorhy-loop.wav', wave(mixdown.samples), 'audio/wav').catch(s.error)
              }
            >
              ↓ WAV
            </button>
          </div>
        </>
      )}
      {active.map((e, i) => (
        <div key={e.id} className="tool-line">
          <b>
            {active.length - i} · {e.tag}
          </b>
          {listen(
            c.records.find((t) => t.id === e.take),
            q,
            '▶ ' + e.tag + ' #' + (active.length - i),
          )}
        </div>
      ))}
    </>
  )
}
function Splice(p: ToolProps) {
  const { voice, go } = context(p)
  return (
    <>
      {voice ? <Editor s={p.s} range={p.r} player={p.player} /> : needVoice()}
      <div className="tools">
        {go('N087')}
        {go('C07')}
      </div>
    </>
  )
}
export default function Production(p: ToolProps) {
  const Panel = (
    { N086: Splice, N087: Punch, N088: Tune, N089: Double, N090: DeEss, N091: Mix, N092: Looper } as Record<
      string,
      (p: ToolProps) => React.ReactNode
    >
  )[p.id]
  return <Panel {...p} />
}
