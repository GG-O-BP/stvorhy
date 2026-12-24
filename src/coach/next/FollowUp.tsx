import { useState, useEffect, useMemo } from 'react'
import type { Song } from '../../audio/core.ts'
import type { Assignment, Material } from '../book.ts'
import { readAsset } from '../../history.ts'
import { tr, label } from '../tools/catalog.ts'
import { Check, Field } from '../fields.tsx'
import { Choose, context, span, type ToolProps } from '../tools/shared.tsx'
import { item } from '../tools/log.ts'
import { commonPassages, followupPart, followupCopies } from './followups.ts'
import { deliver } from './distribute.ts'

const choices = [
  [
    '리듬|Rhythm|リズム',
    '첫 모음이 목표 박에 닿는지 확인|Check whether the first vowel lands on the beat|最初の母音を拍に合わせる',
  ],
  [
    '모라 발음|Mora timing|モーラの発音',
    '말로 읽은 뒤 っ·ん·장음 길이 확인|Speak then check っ, ん and vowel length|読んでから促音・撥音・長音を確認',
  ],
  ['음정|Pitch|音程', '떨기 전 중심 음높이 확인|Check the center before vibrato|揺らす前の音程を確認'],
  [
    '연결|Phrasing|つなぎ',
    '한 호흡 안에서 끝소리까지 연결|Connect the ending within one breath|一息で語尾までつなぐ',
  ],
]
type Result = ReturnType<typeof commonPassages>[number]
function statistics(z: Result) {
  return [
    [tr('박자', 'Rhythm', 'リズム'), z.rhythm],
    [tr('음정', 'Pitch', '音程'), z.pitch],
    [tr('재시도', 'Retry', '再挑戦'), z.tries],
    [tr('구간 보류', 'Hold', '区間の保留'), z.held],
  ]
    .filter(([, n]) => +n >= 2)
    .map(([s, n]) => s + ' ' + n)
    .join(' · ')
}
function Follow({ p, song, parents, z }: { p: ToolProps; song: Song; parents: Assignment[]; z: Result }) {
  const { c, b, listen } = context(p)
  const head = parents[0]
  const suggest = z.rhythm >= 2 && z.rhythm >= z.pitch ? 0 : z.pitch >= 2 ? 2 : 3
  const [index, mode] = useState(suggest),
    [criteria, edit] = useState(label(choices[suggest][1]))
  const [lyrics, include] = useState(!!song.lyrics)
  const part = useMemo(() => {
    try {
      return followupPart(song, head, z.range, lyrics)
    } catch {
      return
    }
  }, [song, head, z.range[0], z.range[1], lyrics])
  const [used, choose] = useState<string[]>(parents.map((t) => t.id)),
    [ready, confirm] = useState(false),
    [busy, wait] = useState(false)
  const selected = parents.filter((t) => used.includes(t.id))
  const goal = tr('보충', 'Practice', '補習') + ' · ' + label(choices[index][0])
  const send = async () => {
    if (!part || !ready || !selected.length) return
    const copies = followupCopies(part, selected, goal, criteria)
    const local = copies.map((t, i) => {
      const prev = b.entries?.find((e) => e.tool === 'K01' && e.link === selected[i].id)
      return item(p.s, 'K01', [part.excerpt.start, part.excerpt.end], {
        take: undefined,
        link: t.id,
        tag: t.origin!,
        text: prev?.text ?? '#' + (i + 1),
        data: prev?.data,
        source: prev?.source ?? head.source,
        done: false,
        key: prev?.key ?? part.setting.key,
        tempo: part.excerpt.tempo,
      })
    })
    wait(true)
    try {
      const valid = () =>
        selected.every((t) => c.book.tasks.includes(t)) &&
        commonPassages(c.book, c.records, head, song).some((v) => v.bar === z.bar)
      if (await deliver(c, copies, part.song, local, valid, 'follow-up.zip')) confirm(false)
    } finally {
      wait(false)
    }
  }
  if (!part)
    return (
      <small>
        {tr('이 구간의 가이드를 다시 확인하세요.', 'Check this passage guide.', 'この範囲のガイドを確認。')}
      </small>
    )
  return (
    <>
      <div className="tool-line">
        <b>
          n={z.students} · {statistics(z)}
        </b>
        <small>
          {tr(
            '여러 학생에게 반복된 신호입니다. 원인은 직접 듣고 고르세요.',
            'Recurring observations. Listen and choose a focus.',
            '複数人に共通する傾向。聴いて課題を選択。',
          )}
        </small>
        {listen(part.song.guide, part.setting.range, '▶ ' + tr('발췌 가이드', 'Guide excerpt', 'ガイド抜粋'))}
        {listen(part.song.backing, part.setting.range, '▶ ' + tr('발췌 반주', 'Backing excerpt', '伴奏抜粋'))}
        <Choose
          name={tr('보충 연습', 'Follow-up', '補習')}
          value={String(index)}
          items={choices.map((v, i) => [String(i), label(v[0])])}
          set={(v) => {
            mode(+v)
            edit(label(choices[+v][1]))
            confirm(false)
          }}
        />
        <Field
          title={tr('공통 기준', 'Criterion', '共通基準')}
          value={criteria}
          set={(v) => {
            edit(v)
            confirm(false)
          }}
        />
        {song.lyrics && (
          <Check
            title={tr('구간 가사 포함', 'Include excerpt lyrics', '範囲の歌詞を含める')}
            value={lyrics}
            set={(v) => {
              include(v)
              confirm(false)
            }}
          />
        )}
        <small>{part.song.lyrics?.cues.map((v) => v.original || v.text).join(' ') || '—'}</small>
      </div>
      <p>
        {tr(
          '개별 키와 성부로 한 소절씩 만듭니다. ZIP을 풀고 해당 번호의 파일만 한 명씩 전달하세요.',
          'Separate key and part per file. Unzip and give each learner their own file only.',
          '個別のキー・声部で作成。解凍して該当番号だけ各自に配布。',
        )}
      </p>
      {parents.map((t, i) => (
        <Check
          key={t.id}
          title={
            '#' +
            (i + 1) +
            ' · ' +
            t.key +
            ' st' +
            (used.includes(t.id) ? ' → assignment-' + (selected.indexOf(t) + 1) + '.stv' : '')
          }
          value={used.includes(t.id)}
          set={(v) => {
            choose(v ? [...used, t.id] : used.filter((x) => x !== t.id))
            confirm(false)
          }}
        />
      ))}
      <Check
        title={tr(
          '구간과 개별 파일 번호 확인',
          'Checked excerpt and file numbers',
          '区間とファイル番号を確認',
        )}
        value={ready}
        set={confirm}
      />
      <button
        disabled={!ready || busy || !selected.length || !criteria.trim()}
        onClick={() => void send().catch(p.s.error)}
      >
        ↓ follow-up.zip · {selected.length}
      </button>
    </>
  )
}
function Group({ p, parents }: { p: ToolProps; parents: Assignment[] }) {
  const { c, b } = context(p),
    head = parents[0]
  const [song, load] = useState<Song>()
  const [bar, select] = useState(0)
  useEffect(() => {
    let active = true
    void readAsset<Material>(c.profile, head.id)
      .then((v) => {
        if (active && v) load(v.song)
      })
      .catch(p.s.error)
    return () => {
      active = false
    }
  }, [c.profile, head.id])
  const stats = useMemo(() => commonPassages(b, c.records, head, song), [b, p.s.records, song, head])
  const active = stats.find((z) => z.bar === bar) ?? stats[0]
  if (!active || !song)
    return (
      <p>
        {tr(
          '동의하고 부른 학생이 다섯 명 이상인 구간에서 두 명 이상에게 반복된 항목만 표시합니다.',
          'Shows repeated issues only with at least five consenting singers and two matching observations.',
          '同意して歌った5人以上の区間で2人以上に共通する傾向のみ表示。',
        )}
      </p>
    )
  return (
    <>
      <Choose
        name={tr('공통 구간', 'Common passage', '共通の範囲')}
        value={String(active.bar)}
        items={stats.map((x) => [
          String(x.bar),
          (x.timed ? '#' + x.bar + ' · ' : '') + span(x.range) + ' · ' + statistics(x),
        ])}
        set={(v) => {
          p.player.stop()
          select(+v)
        }}
      />
      <Follow p={p} parents={parents} song={song} z={active} key={active.bar} />
    </>
  )
}
export default function FollowUp(p: ToolProps) {
  const { b, c, go } = context(p)
  const groups = [
    ...new Set(
      b.tasks
        .filter((t) => t.origin && b.entries?.some((e) => e.tool === 'K01' && e.link === t.id))
        .map((t) => t.origin!),
    ),
  ]
  const [v, set] = useState(c.drafts.get('group-id') ?? '')
  const group = groups.includes(v) ? v : groups[0]
  const originals = b.tasks.filter(
    (t) => t.origin === group && b.entries?.some((e) => e.tool === 'K01' && e.link === t.id),
  )
  const basis = originals[0]
  const parents = originals.filter(
    (t) =>
      t.source === basis.source && t.tempo === basis.tempo && t.range.every((v, i) => v === basis.range[i]),
  )
  if (!b.teacher)
    return (
      <button onClick={() => c.show('레슨')}>
        {tr('레슨에서 강사 보기 선택', 'Enable teacher view in Lessons', 'レッスンで講師表示を選択')}
      </button>
    )
  if (!groups.length) return go('K01')
  return (
    <>
      <Choose
        name={tr('공통 과제', 'Class assignment', '共通課題')}
        value={group}
        items={groups.map((x, i) => [x, i + 1 + ' · ' + b.tasks.find((t) => t.origin === x)!.goal])}
        set={(v) => {
          set(v)
          c.drafts.set('group-id', v)
          p.player.stop()
        }}
      />
      <button
        onClick={() => {
          c.drafts.set('group-id', group)
          c.browse('K08')
        }}
      >
        {tr('반별 집계에서 동의 관리', 'Manage consent in class overview', '集計で同意を管理')} →
      </button>
      <Group key={parents[0].id} p={p} parents={parents} />
      {go('K01')}
    </>
  )
}
