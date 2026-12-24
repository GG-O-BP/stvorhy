import { useState, useMemo, useEffect, useRef } from 'react'
import { SR, seconds, type Segment } from '../../audio/core.ts'
import { scoreFile } from './material.ts'
import { realign, type Anchor } from '../tools/arrange.ts'
import { tr } from '../tools/catalog.ts'
import { context, Choose, span, needGuide, type ToolProps } from '../tools/shared.tsx'
import { applyMix } from '../tools/Arrange.tsx'
import { Num, Check } from '../fields.tsx'
import { audioClock, barPositions, clock, type Sheet } from '../score.ts'
import {
  alignBars,
  adjustBar,
  mappedSheet,
  probeChanges,
  savedAnchors,
  initialAnchors,
  residuals,
  backingBeats,
  twoBeats,
  type Suggestion,
} from './alignment.ts'
import { notePositions } from '../notes.ts'
import { piano } from '../piano.ts'
import { Plot } from './UI.tsx'

export function SheetInput({ p, choose }: { p: ToolProps; choose: (sheet: Sheet) => void }) {
  const { s } = p,
    { song, c, go } = context(p)
  const profile = c.profile
  return (
    <>
      <label>
        {tr('악보 열기', 'Open score', '楽譜を開く')} · MusicXML / MIDI{' '}
        <input
          type="file"
          accept=".mxl,.xml,.musicxml,.mid,.midi"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f)
              void scoreFile(f, s.prefs.bpm)
                .then((x) => {
                  if (s.song === song && c.profile === profile) choose(x)
                })
                .catch(s.error)
            e.target.value = ''
          }}
        />
      </label>
      <div className="tools">
        {song.sheet && (
          <button onClick={() => choose(song.sheet!)}>
            {tr('곡에 붙인 악보', 'Song score', '曲の楽譜')} · {song.sheet.title}
          </button>
        )}
        {c.draft && c.draft !== song.sheet && (
          <button onClick={() => choose(c.draft!)}>
            {tr('편집 중인 악보', 'Draft', '編集中')} · {c.draft.title}
          </button>
        )}
        {go('H04')}
        {p.id !== 'N098' && go('N098')}
      </div>
    </>
  )
}
function ScoreMatch(p: ToolProps) {
  const { s, r } = p,
    { song, voice, guide, c, listen, add } = context(p)
  const [source, pick] = useState(voice ? 'v' : 'g'),
    [all, full] = useState(true),
    [review, only] = useState(false)
  const [sheet, open] = useState(song.sheet ?? c.draft),
    [points, set] = useState<Suggestion[]>([]),
    [error, warn] = useState('')
  const trk = source === 'v' ? voice : guide
  const rate = c.tempo
  const pins = useRef<Suggestion[]>([])
  const choose = (x: Sheet) => {
    pins.current = []
    open(x)
    set([])
    warn('')
  }
  const lock = (i: number, patch: Partial<Suggestion>) => {
    const next = adjustBar(points, i, patch)
    pins.current = next.filter((x) => x.locked)
    set(next)
  }
  useEffect(() => {
    if (!all) {
      set([])
      warn('')
    }
  }, [all, ...r])
  useEffect(() => p.player.stop(), [points, source])
  const draft = useMemo(() => {
    if (!sheet || !points.length) return
    try {
      return mappedSheet(sheet, points)
    } catch {
      return
    }
  }, [sheet, points])
  const [key, transpose] = useState(c.key)
  const bar = tr('마디', 'Bar', '小節')
  const match = () => {
    if (!sheet || !trk) return
    try {
      const basis = pins.current.length ? { ...sheet, sync: pins.current } : sheet
      const result = alignBars(basis, trk.frames, all ? [0, s.duration] : r, key, rate)
      warn(
        result.length
          ? ''
          : tr(
              '일치하는 음을 찾지 못했습니다. 성부와 키를 확인하세요.',
              'No matching pitches. Check key and part.',
              '一致音なし。声部とキーを確認。',
            ),
      )
      set(result)
    } catch (e) {
      s.error(e)
    }
  }
  const save = () => {
    if (!sheet) return
    try {
      if (!draft) return
      const synced = draft
      const tag = bar + ' × ' + String(points.filter((x) => x.bar != null && !x.skip && !x.end).length)
      const uid = crypto.randomUUID()
      const saved = {
        baseTempo: rate,
        baseKey: c.key,
        baseBackingKey: c.backingKey,
        mix: s.mix,
        offset: s.offset,
      }
      add({ text: sheet.title, tag, link: uid, take: undefined })
      c.practice(
        { ...song, uid, student: undefined, sheet: synced, name: song.name + ' · ' + tag },
        s.prefs.bpm,
        true,
      )
      Object.assign(s, saved)
      c.draft = synced
      s.setLoop(r, true)
    } catch (e) {
      s.error(e)
    }
  }
  const listenBar = (i: number) => {
    if (!sheet) return
    const x = points[i],
      next = points[i + 1]
    const sec = clock(sheet.tempo)
    const notes = sheet.parts[sheet.selected].notes
      .filter((n) => n.end > x.beat && n.start < next.beat)
      .map((n) => ({
        note: n.note + key,
        start: (sec(Math.max(n.start, x.beat)) - sec(x.beat)) / rate,
        end: (sec(Math.min(n.end, next.beat)) - sec(x.beat)) / rate,
      }))
    if (!notes.length) return
    const demo = piano(notes, bar, s.prefs.a4)
    p.player.play('♪ ' + (i + 1), [demo.guide!], [0, demo.duration])
  }
  return (
    <>
      <p>
        {tr(
          '악보 음과 실제 발성을 순서대로 비교합니다. ?와 생략 후보를 듣고 잠그세요.',
          'Match notes to sung attacks. Review uncertain and omitted bars, then lock.',
          '楽譜と歌声を順に照合。?と省略候補を聴いて固定。',
        )}
      </p>
      {sheet ? (
        <b>
          {sheet.title} · {barPositions(sheet).length - 1} {bar}
        </b>
      ) : (
        <SheetInput p={p} choose={choose} />
      )}
      {sheet && (
        <details>
          <summary>{tr('다른 악보', 'Other score', '別の楽譜')}</summary>
          <SheetInput p={p} choose={choose} />
        </details>
      )}
      {sheet && !voice && !guide && needGuide()}
      {sheet && (voice || guide) && (
        <>
          <div className="fields">
            <Choose
              name={tr('성부', 'Voice', '声部')}
              value={String(sheet.selected)}
              set={(v) => choose({ ...sheet, selected: +v })}
              items={sheet.parts.map((part, i) => [String(i), part.name])}
            />
            {voice && guide && (
              <Choose
                name={tr('비교 대상', 'Source', '音源')}
                value={source}
                set={(v) => {
                  pick(v)
                  set([])
                }}
                items={[
                  ['v', tr('내 녹음', 'My take', '録音')],
                  ['g', tr('가이드', 'Guide', 'ガイド')],
                ]}
              />
            )}
            <Num
              value={key}
              min={-24}
              max={24}
              set={(n) => {
                transpose(n)
                set([])
              }}
              title={tr('악보 이조', 'Transpose score', '楽譜移調')}
            />
          </div>
          <Check
            value={all}
            set={(v) => {
              full(v)
              set([])
            }}
            title={tr('곡 전체로 비교', 'Use full song', '曲全体を照合')}
          />
          {!all && (
            <small>
              {tr(
                '악보 전체를 선택한 음원 구간에 맞춥니다. 이 구간에 없는 마디는 생략 후보입니다.',
                'Align the full score to this excerpt. Absent measures may be marked for omission.',
                '楽譜全体を選択音源に照合。区間外の小節は省略候補です。',
              )}
            </small>
          )}
          <button onClick={match}>{tr('마디 위치 제안', 'Suggest bar times', '小節候補を作成')}</button>
          {error && <p role="alert">{error}</p>}
          {!!points.length && (
            <>
              <Check
                value={review}
                set={only}
                title={tr('불확실·생략만 보기', 'Show only uncertain and skipped bars', '不明・省略だけ表示')}
              />
              <small role="status">
                {tr('잠금', 'Locked', '固定')} {points.filter((x) => x.locked).length} · ↷{' '}
                {tr('생략', 'Skipped', '省略')} {points.filter((x) => x.skip).length}
              </small>
              {points.map((x, i) => {
                if (review && !x.uncertain && !x.skip && draft) return null
                const a = x.time / rate,
                  b = (points[i + 1]?.time ?? x.time) / rate
                const fixed = sheet.sync?.some((y) => y.locked && y.beat === x.beat)
                return (
                  <div
                    key={i}
                    className="tool-line"
                    data-bar={x.end ? 'end' : x.bar == null ? 'beat-' + x.beat : x.bar + 1}
                  >
                    <b>
                      {x.end
                        ? tr('끝', 'End', '終了')
                        : x.bar == null
                          ? '♩ ' + x.beat
                          : bar + ' ' + (x.bar + 1)}
                      {x.uncertain ? ' ?' : ''} {x.skip ? '↷' : ''} {seconds(a, true)}
                    </b>
                    <div className="tools">
                      {!!points[i + 1] && (
                        <button onClick={() => listenBar(i)}>
                          ♪ {bar} {x.bar == null ? '' : x.bar + 1}
                        </button>
                      )}
                      {b > a + 0.02 && !x.skip && listen(trk, [a, b], '▶ ' + span([a, b]))}
                    </div>
                    <div className="fields">
                      {!x.locked && !x.skip && (
                        <Num
                          title={tr('곡 시각 (초)', 'Song time (s)', '曲時刻 (秒)')}
                          min={0}
                          max={s.duration}
                          value={a}
                          step={0.01}
                          set={(v) => lock(i, { time: v * rate })}
                        />
                      )}
                      {!x.end && !x.locked && (
                        <Check
                          title={tr('마디 생략', 'Omit', '省略')}
                          value={!!x.skip}
                          set={(v) => lock(i, { skip: v })}
                        />
                      )}
                      {!x.skip && (
                        <Check
                          title={tr('잠금', 'Lock', '固定')}
                          value={!!x.locked}
                          disabled={fixed}
                          set={(v) => lock(i, { locked: v, uncertain: !v })}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
              {!draft && (
                <p role="alert">
                  {tr(
                    '마디 순서와 잠금을 확인하세요. 생략하지 않은 지점은 25ms 이상 떨어져야 합니다.',
                    'Check order and locks. Keep included points at least 25 ms apart.',
                    '小節順・固定を確認し、省略しない点は25ms以上空けてください。',
                  )}
                </p>
              )}
              <button disabled={!draft} onClick={save}>
                {tr('연결한 연습본 열기', 'Open aligned copy', '同期した練習版を開く')}
              </button>
            </>
          )}
        </>
      )}
    </>
  )
}
function Bed(p: ToolProps) {
  const { s, r } = p,
    { song, c, logs, here, listen, add, go } = context(p),
    d = s.duration,
    source = song.backing,
    dt = (source?.length ?? 0) / SR,
    offset = s.offset
  const previous = logs.find((e) => song.uid && e.link === song.uid)
  const applied = useMemo(() => savedAnchors(previous?.data), [previous])
  const old = here.filter((e) => e.key === c.key && e.tempo === c.tempo && e.data).slice(0, 6)
  const [points, set] = useState<Anchor[]>(() => initialAnchors(dt, d, offset)),
    [part, choose] = useState(song.sheet ? 0 : song.guide ? 1 : 2)
  const [mapped, render] = useState<{ points: Anchor[]; x: Float32Array }>(),
    [busy, working] = useState(false)
  const [unit, change] = useState(s.prefs.bpm)
  const [manual, write] = useState(0)
  const events = useMemo(() => (source ? backingBeats(source) : []), [source])
  const triggers = useMemo(() => {
    const sheet = song.sheet
    if (sheet && part === 0) {
      const sec = audioClock(sheet)
      return Array.from(new Set(sheet.parts[sheet.selected].notes.map((n) => sec(n.start) / c.tempo)))
    }
    if (song.guide && part !== 2) return notePositions(song.guide.frames, [0, d]).map((n) => n.start)
    return Array.from({ length: Math.ceil((d * unit) / 60) }, (_, i) => (i * 60) / unit)
  }, [part, song, d, unit, c.tempo])
  const slices = useMemo(
    () => residuals(points, events, triggers, offset),
    [events, triggers, points, offset],
  )
  const output = mapped?.points === points ? mapped.x : undefined
  const heard = useMemo(
    () =>
      output
        ? residuals(
            [
              { bar: 0, audio: 0 },
              { bar: d, audio: d },
            ],
            backingBeats(output),
            triggers,
          )[0]?.values
        : undefined,
    [output, triggers, d],
  )
  const measured = useMemo(() => new Map(heard?.map((h) => [h.t, h.after])), [heard])
  const lines = useMemo(
    () => [
      slices.flatMap((row) => row.values.flatMap((x) => (x.before == null ? [] : [{ t: x.t, y: x.before }]))),
      (heard ?? slices.flatMap((row) => row.values)).flatMap((x) =>
        x.after == null ? [] : [{ t: x.t, y: x.after }],
      ),
    ],
    [slices, heard],
  )
  useEffect(() => {
    set(initialAnchors(dt, d, offset))
    render(undefined)
  }, [source, dt, d, offset])
  useEffect(() => p.player.stop(), [points, part, unit])
  if (!source)
    return (
      <>
        {needGuide()}
        {go('H03')}
      </>
    )
  const correct = !!probeChanges(points, dt, d) && slices.length > 0 && !slices.some((v) => v.outside)
  const patch = (i: number, change: Partial<Anchor>) => {
    p.player.stop()
    set(points.map((v, j) => (i === j ? { ...v, ...change } : v)))
  }
  const align = async () => {
    working(true)
    p.player.stop()
    try {
      const x = await realign(source, points, d)
      if (s.song === song && s.coach.tool === p.id) render({ points, x })
    } finally {
      working(false)
    }
  }
  const play = (q: Segment, after: boolean, i: number) =>
    listen(
      { samples: after ? output! : source, start: after ? 0 : offset, frames: [] },
      q,
      (after ? tr('후', 'After', '後') : tr('전', 'Before', '前')) + ' ▶ #' + (i + 1) + ' ' + span(q),
    )
  const at = manual || r[0] || d * 0.5
  return (
    <>
      <p>
        {tr(
          '곡과 반주의 같은 순간을 짝지으세요. 간격 25ms 이상, 변환 비율 0.35–1.95배입니다.',
          'Pair matching moments. Keep points 25 ms apart and rates within 0.35–1.95×.',
          '曲と伴奏の同じ瞬間を対応。25ms以上、倍率0.35〜1.95倍。',
        )}
      </p>
      {applied && (
        <details>
          <summary>
            {tr('이 버전에 적용된 위치표', 'Map applied to this version', 'この版に使用した同期点')} ·{' '}
            {applied.length}
          </summary>
          {applied.map((x, i) => (
            <p key={i}>
              {seconds(x.bar, true)} ← {seconds(x.audio, true)} {x.skip ? '↷' : ''}
            </p>
          ))}
        </details>
      )}
      {old.length > 0 && (
        <details>
          <summary>{tr('이전 위치표 불러오기', 'Load a previous map', '以前の同期点を開く')}</summary>
          <div className="tools">
            {old.map((e) => {
              const saved = savedAnchors(e.data)
              return (
                saved &&
                probeChanges(saved, dt, d) && (
                  <button key={e.id} onClick={() => set(saved)}>
                    {new Date(e.at).toLocaleString()} · {saved.length}
                  </button>
                )
              )
            })}
          </div>
        </details>
      )}
      {points.map((a, i) => (
        <div className="fields" key={i} data-anchor={i + 1}>
          <Num
            title={tr('곡 (초)', 'Song (s)', '曲 (秒)')}
            min={0}
            max={d}
            value={a.bar}
            step={0.01}
            set={(v) => patch(i, { bar: v })}
          />
          <Num
            title={tr('반주 (초)', 'Backing (s)', '伴奏 (秒)')}
            min={0}
            max={dt}
            value={a.audio}
            step={0.01}
            set={(v) => patch(i, { audio: v })}
          />
          {i < points.length - 1 && (
            <Check
              title={tr('여기부터 건너뛰기', 'Skip from here', 'ここから省略')}
              value={!!a.skip}
              set={(v) => patch(i, { skip: v })}
            />
          )}
          {points.length > 2 && (
            <button onClick={() => set(points.filter((_, j) => j !== i))}>× #{i + 1}</button>
          )}
        </div>
      ))}
      <div className="fields">
        <Num
          title={tr('추가 위치 (초)', 'Add at (s)', '追加位置 (秒)')}
          value={at}
          min={0.025}
          max={d - 0.025}
          step={0.01}
          set={write}
        />
        <button
          disabled={
            at < 0.025 || at > d - 0.025 || points.some((v) => Math.abs(v.bar - at) < 0.025 - 1e-9) || busy
          }
          onClick={() => {
            set(
              [...points, { bar: at, audio: Math.max(0, Math.min(dt, at - offset)) }].sort(
                (a, b) => a.bar - b.bar,
              ),
            )
          }}
        >
          + {tr('대응점', 'Anchor', '対応点')}
        </button>
      </div>
      {!correct && (
        <p role="alert">
          {tr(
            '시각 순서·간격과 비율을 확인하세요.',
            'Check order, spacing and rates.',
            '順序・間隔・倍率を確認。',
          )}
        </p>
      )}
      <div className="fields">
        <Choose
          name={tr('점검 기준', 'Reference', '基準')}
          items={[
            ...(song.sheet ? [['0', tr('악보', 'Score', '楽譜')] as [string, string]] : []),
            ...(song.guide ? [['1', tr('가이드', 'Guide', 'ガイド')] as [string, string]] : []),
            ['2', 'BPM'],
          ]}
          value={String(part)}
          set={(v) => choose(+v)}
        />
        {part === 2 && <Num title="BPM" value={unit} min={30} max={300} set={change} />}
      </div>
      <small>
        {tr(
          '기준음 시작과 가장 가까운 반주 소리의 차이입니다. 미확인은 비웁니다.',
          'Nearest backing attack minus target time. Empty if unmatched.',
          '伴奏の直近の音と基準の時間差。不明は空白。',
        )}
      </small>
      <Plot
        lines={lines}
        gap={4}
        range={[0, d]}
        marks={points.map((x) => x.bar)}
        unit="ms"
        description="Δ ms"
      />
      <small>
        {tr('전', 'Before', '前')} →{' '}
        {output
          ? tr('후 · 실제 재측정', 'After · remeasured', '後・再計測')
          : tr('후 · 예상', 'After · projected', '後・予測')}{' '}
        (ms)
      </small>
      {slices.map(({ a, b, large, rate, values }, i) => {
        const q = twoBeats(
          values.reduce(
            (t, x) =>
              Math.abs((output ? measured.get(x.t) : x.after) ?? 0) >
              Math.abs((output ? measured.get(t.t) : t.after) ?? 0)
                ? x
                : t,
            {
              t: (a.bar + b.bar) / 2,
              after: undefined as number | undefined,
              before: undefined as number | undefined,
            },
          ).t,
          unit,
          d,
        )
        return (
          <div key={i} className="tool-line">
            <b>
              {large ? '⚠ ' : ''} {seconds(a.bar, true)} – {seconds(b.bar, true)} ·{' '}
              {a.skip ? '↷' : rate.toFixed(3) + '×'}
            </b>
            <div className="tools">
              {play(q, false, i)}
              {output && play(q, true, i)}
            </div>
            <details>
              <summary>
                {tr('박별 차이', 'Per attack', '拍ごとのずれ')} · {values.length}
              </summary>
              {values.map((e, j) => (
                <p key={j}>
                  {seconds(e.t, true)}　{e.before ?? '—'} →{' '}
                  {output ? (measured.get(e.t) ?? '—') : (e.after ?? '—')}
                </p>
              ))}
            </details>
          </div>
        )
      })}
      <button disabled={busy || !correct} onClick={() => void align().catch(s.error)}>
        {busy ? '…' : tr('정렬 후 다시 측정', 'Align and remeasure', '同期して再測定')}
      </button>
      {output && (
        <button
          onClick={() => {
            const id = crypto.randomUUID()
            if (!add({ tag: '↔', text: song.name, data: JSON.stringify(points), link: id, take: undefined }))
              return
            applyMix(p, output, 0, s.mix.guide, id)
          }}
        >
          {tr('새 위치표로 연습', 'Practice with this map', 'この対応で練習')}
        </button>
      )}
    </>
  )
}
export default function Align(p: ToolProps) {
  return p.id === 'N096' ? <ScoreMatch {...p} /> : <Bed {...p} />
}
