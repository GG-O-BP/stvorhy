import { useState, useEffect } from 'react'
import { at, midi, noteName, SR, seconds, type Track, type Segment } from '../../audio/core.ts'
import { wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { readAsset, putAsset, read } from '../../history.ts'
import { Duo } from '../Duo.tsx'
import { piano } from '../piano.ts'
import { voiced } from '../analysis.ts'
import { timed } from '../score.ts'
import { combine } from '../ensemble.ts'
import { Check, Field, Num } from '../fields.tsx'
import { timing } from './words.ts'
import { partDrift, type Duet } from './duet.ts'
import {
  AddScore,
  cut,
  span,
  Choose,
  Trace,
  signed,
  context,
  needGuide,
  needVoice,
  type ToolProps,
} from './shared.tsx'
import { tr, label } from './catalog.ts'
import { record } from './Next.tsx'
import { Film } from './Film.tsx'
function Pair(p: ToolProps) {
  const { s, player } = p,
    { c, logs, add } = context(p)
  const [data, set] = useState<Duet>()
  const profile = c.profile
  const keep = async (d: Duet) => {
    const media = crypto.randomUUID()
    await putAsset(profile, media, d)
    if (c.profile !== profile) return
    add({
      media,
      take: undefined,
      tag: 'A+B',
      value: d.warnings.length,
      range: [0, d.channels[0].length / SR],
    })
    set(d)
  }
  return (
    <>
      <Duo s={s} onPair={keep} />
      <p>
        {tr(
          '두 채널은 개인 성적과 분리합니다. 표시된 시각에는 누음이나 시계 차이가 의심됩니다.',
          'No individual scores. Marked times may contain bleed or clock drift.',
          '個別採点なし。表示区間は音漏れや時計差の候補です。',
        )}
      </p>
      {logs.map((e) => (
        <button key={e.id} onClick={() => void readAsset<Duet>(profile, e.media!).then(set).catch(s.error)}>
          {new Date(e.at).toLocaleString()} · {span(e.range)}
        </button>
      ))}
      {data && (
        <>
          <p>
            Δ {signed(data.alignment.lag, ' ms')} · ↗ {signed(data.alignment.change, ' ms')}
          </p>
          <div className="tools">
            {['A', 'B', 'A+B'].map((v, i) => (
              <button
                key={v}
                onClick={() => player.play(v, i === 2 ? data.channels : [data.channels[i]], p.r)}
              >
                ▶ {v}
              </button>
            ))}
          </div>
          {data.warnings.map((r) => (
            <button
              key={r[0]}
              onClick={() =>
                player.play(
                  span(r),
                  data.channels.map((x) => x.slice(Math.max(0, (r[0] - 0.3) * SR), (r[1] + 0.3) * SR)),
                  r,
                )
              }
            >
              {span(r)}
            </button>
          ))}
        </>
      )}
    </>
  )
}
function DuetReview(p: ToolProps) {
  const { s, r, id } = p,
    { c, take, song, voice, listen, add, here } = context(p)
  const options = c.overlapping(r).filter((v) => v.id !== take?.id && !v.conditions?.mixed)
  const [which, pick] = useState(''),
    [other, set] = useState<Track>(),
    [interval, shift] = useState(7),
    [useGuide, check] = useState(false)
  const peer = options.find((x) => x.id === which) ?? options[0]
  useEffect(() => {
    let live = true
    set(undefined)
    if (peer)
      void read(peer.id)
        .then((v) => {
          if (live) set(v.student)
        })
        .catch(s.error)
    return () => {
      live = false
    }
  }, [peer?.id])
  if (!take || !voice || !peer || take.conditions?.mixed) return needVoice()
  const guard = here.filter((e) => e.link === peer.id && e.take === take.id).map((e) => e.range)
  const cues = song.lyrics?.cues ?? []
  const diff = (a?: number, b?: number) => (a == null || b == null ? undefined : 1000 * (b - a))
  const rows = cues
    .flatMap((cue, i) => {
      if (cue.t < r[0] || cue.t >= r[1] || !other || guard.some((q) => q[0] <= cue.t && q[1] > cue.t))
        return []
      const a = timing(voice, cues, i, true),
        b = timing(other, cues, i, true)
      if (!a || !b || !take.conditions?.checked || !peer.conditions?.checked) return []
      const gaps = [diff(a.onset, b.onset), diff(a.vowel, b.vowel), diff(a.coda, b.coda)]
      return [
        {
          name: cue.text,
          gaps,
          score: Math.max(...gaps.map((x) => Math.abs(x ?? 0))),
          range: [cue.t, cues[i + 1]?.t ?? s.duration] as Segment,
        },
      ]
    })
    .sort((a, b) => b.score - a.score)
  const evidence = (range: Segment) => (
    <div className="tools">
      {listen(voice, cut(range), 'A ' + span(range))}
      {listen(other, cut(range), 'B ' + span(range))}
      <button onClick={() => add({ range, link: peer.id, tag: '✓' })}>
        {tr('의도한 차이', 'Intentional', '意図した差')}
      </button>
    </div>
  )
  return (
    <>
      <Choose
        name="B"
        items={options.map((v) => [v.id, new Date(v.created).toLocaleString()])}
        value={peer.id}
        set={pick}
      />
      <Trace r={r} lines={[voice.frames, other?.frames]} />
      {id === 'I02' ? (
        <>
          <p>
            {tr(
              '두 녹음의 발음 정렬과 지연 확인 후 첫 자음·모음·끝 자음 차이를 표시합니다.',
              'Align and calibrate both takes for consonant, vowel and coda differences.',
              '両方の発音と遅延を確認後、子音・母音・末尾の子音差を表示。',
            )}
          </p>
          {rows.map((v) => (
            <div className="tool-line" key={v.range[0]}>
              {v.name} · {v.gaps.map((n) => signed(n, ' ms')).join(' / ')}
              {evidence(v.range)}
            </div>
          ))}
          {context(p).go('F04')}
        </>
      ) : (
        <>
          <Num
            title={tr('B 성부 간격', 'B interval', 'B音程')}
            value={interval}
            min={-24}
            max={24}
            set={shift}
          />
          <Check
            title={tr('B에 가이드 선율 지정', 'Use guide for B', 'Bをガイドにする')}
            value={useGuide}
            set={check}
          />
          {other &&
            partDrift(voice, other, r, useGuide ? song.guide : undefined, interval, guard).map((v) => (
              <div className="tool-line" key={v.range[0]}>
                <b>
                  {label(
                    {
                      unison: '유니슨|Unison|ユニゾン',
                      away: '다른 성부 후보|Possible part switch|声部移動候補',
                      back: '복귀 후보|Return|復帰候補',
                      other: '간격 차이|Interval change|音程差',
                      bleed: '누음 보류|Possible bleed|音漏れ保留',
                    }[v.kind],
                  )}
                </b>
                {signed(v.expected)} → {signed(v.actual)} {evidence(v.range)}
              </div>
            ))}
        </>
      )}
      {evidence(r)}
    </>
  )
}
function Packs(p: ToolProps) {
  const { s } = p,
    { song } = context(p)
  const [draft, choose] = useState(!song.sheet)
  const sheet = draft ? s.coach.draft : song.sheet
  const source = (
    <>
      {s.coach.draft && song.sheet && (
        <Check
          title={tr('편집 중인 악보 사용', 'Use score draft', '編集中の楽譜を使う')}
          value={draft}
          set={choose}
        />
      )}
      {sheet && (
        <b>
          {sheet.title} · {sheet.parts.length}
        </b>
      )}
      <AddScore />
    </>
  )
  if (!sheet || sheet.parts.length < 2)
    return (
      <>
        <p>
          {tr(
            '성부가 두 개 이상인 악보를 불러오거나 악보 편집에서 성부를 복제하세요.',
            'Load a score with at least two parts or duplicate a part in the editor.',
            '2声以上の楽譜を読み込むか編集画面で声部を複製してください。',
          )}
        </p>
        {source}
      </>
    )
  const make = async (i: number) => {
    const { zipSync } = await import('fflate')
    const parts = sheet.parts.map((v, k) => piano(timed(sheet, k), v.name, s.prefs.a4))
    const d = Math.max(...parts.map((v) => v.duration))
    const mix = (own: number, rest: number) =>
      wave(
        combine(
          parts.map((v, k) => ({ samples: v.guide!.samples, start: 0, gain: k === i ? own : rest })),
          d,
        ),
      )
    const first = timed(sheet, i)[0]
    const cue = piano([{ start: 0, end: 1, note: first.note }], '♪', s.prefs.a4)
    await saveFile(
      'part-' + (i + 1) + '.zip',
      zipSync({
        '01-entry.wav': wave(cue.guide!.samples),
        '02-focus.wav': mix(1, 0.25),
        '03-all.wav': mix(0.65, 0.65),
        '04-minus.wav': mix(0, 0.7),
      }),
      'application/zip',
    )
  }
  return (
    <>
      {source}
      <p>
        {tr(
          '악보에서 합성한 진입음·강조·균형·제외 네 가지를 성부별로 저장합니다.',
          'Four synthesized files per part. Entry, focus, balance and minus.',
          '楽譜から入り・強調・均等・除外を合成。',
        )}
      </p>
      {sheet.parts.map((v, i) => (
        <button key={i} disabled={!timed(sheet, i).length} onClick={() => void make(i).catch(s.error)}>
          {v.name} ZIP ↓
        </button>
      ))}
    </>
  )
}
export function Performance(p: ToolProps) {
  const { s, id, r } = p,
    { c, b, song } = context(p)
  const [role, write] = useState(b.part),
    [wait, change] = useState(true),
    [minutes, set] = useState(0)
  const [entries, load] = useState<Record<string, string>>({})
  useEffect(() => {
    if (id !== 'I06') return
    let active = true
    void (async () => {
      const result: Record<string, string> = {}
      for (const item of b.sets) {
        if (!active || !c.records.some((v) => v.id === item.take)) continue
        const g = (await read(item.take))?.guide
        const f = g?.frames.find((x) => x.t >= item.range[0] && voiced(x)) ?? at(g?.frames, item.range[0])
        if (f?.hz) result[item.id] = noteName(midi(f.hz))
      }
      if (active) load(result)
    })().catch(s.error)
    return () => {
      active = false
    }
  }, [b.sets, id])
  if (id === 'I01') return <Pair {...p} />
  if (id === 'I02' || id === 'I03') return <DuetReview {...p} />
  if (id === 'I04') return <Packs {...p} />
  if (id === 'I07' || id === 'I08') return <Film {...p} />
  if (id === 'I05' && !song.lyrics?.cues.length) return needGuide()
  if (id === 'I05')
    return (
      <>
        <Field title={tr('내 역할', 'Role', '役割')} value={role} set={write} />
        <p>
          {tr(
            '좌우 화살표로 한 줄씩 이동합니다. 자동을 누르면 재생 위치로 돌아갑니다.',
            'Arrows turn lines. Auto returns to the playhead.',
            '左右キーで行移動。自動で再生位置に戻ります。',
          )}
        </p>
        <button
          disabled={!song.lyrics?.cues.length}
          onClick={() => record(p, { tag: role }, { stage: '가사', prompter: role, taskRange: true }, r)}
        >
          ● {tr('프롬프터로 녹음', 'Record with prompter', 'プロンプター録音')}
        </button>
      </>
    )
  const total = b.sets.reduce((n, x) => n + x.range[1] - x.range[0] + (x.pause ?? 0), 0)
  return (
    <>
      <div className="tool-callout">
        <strong>{seconds(total)}</strong>→ {new Date(Date.now() + total * 1000).toLocaleTimeString()}
      </div>
      <Num
        title={tr('멘트·준비·휴식 (초)', 'Talk, prep and rest (s)', 'トーク・準備・休憩 (秒)')}
        value={minutes}
        min={0}
        max={3600}
        set={set}
      />
      <Field title={tr('곡 시작 큐', 'Entry cue', '開始合図')} value={role} set={write} />
      <Check title={tr('직접 시작 큐', 'Manual cue', '手動キュー')} value={wait} set={change} />
      <button
        disabled={!s.current}
        onClick={() =>
          c.update({
            sets: [
              ...b.sets,
              {
                id: crypto.randomUUID(),
                take: s.current!.id,
                name: song.name,
                range: r,
                cue: role,
                pause: minutes,
                manual: wait,
              },
            ],
          })
        }
      >
        + {song.name}
      </button>
      <div className="tools">
        {context(p).go('N109')}
        {context(p).go('N112')}
      </div>
      {b.sets.map((x, i) => (
        <div className="tool-line" key={x.id}>
          {x.name} · {entries[x.id] ?? '—'} ·{' '}
          {signed(c.records.find((v) => v.id === x.take)?.conditions?.key)} · +{x.pause ?? 0}s{' '}
          {x.manual ? '▶' : ''}
          <div className="tools">
            <button
              disabled={!i}
              onClick={() => {
                const sets = b.sets.slice()
                sets.splice(i, 1)
                sets.splice(i - 1, 0, x)
                c.update({ sets })
              }}
            >
              ↑
            </button>
            <button onClick={() => void c.concert(i)}>▶ {x.cue}</button>
            <Check
              title={tr('직접 시작', 'Manual cue', '手動開始')}
              value={x.manual !== false}
              set={(manual) => c.update({ sets: b.sets.map((v) => (v === x ? { ...x, manual } : v)) })}
            />
          </div>
        </div>
      ))}
    </>
  )
}
