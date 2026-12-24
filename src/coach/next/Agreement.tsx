import { Command } from '../../Command.tsx'
import { useState } from 'react'
import type { Segment } from '../../audio/core.ts'
import { Check, Field } from '../fields.tsx'
import { Choose, context, span, type ToolProps } from '../tools/shared.tsx'
import { label, tr } from '../tools/catalog.ts'
import { amend, type LogItem } from '../tools/log.ts'
import { shuffleIndices } from './blind.ts'
import { ballots, criteriaOf, observerKey, raterStats, soundRange } from './evaluations.ts'
import { ExampleRange, useExampleRange } from './ListenPanel.tsx'
import { takeLabel } from './UI.tsx'

const guide = [
  '첫 자음이 박에 맞는가|Consonant in time|子音が拍に合う',
  '모음의 음정이 유지되는가|Is the vowel in tune?|母音の音程が安定',
  '구절 끝까지 연결되는가|Connected to the end|語尾までつながる',
]
const scale = [
  '모름|Unsure|不明',
  '1 · 아직 어려움|1 · Difficult|1 · 未達',
  '2 · 가끔|2 · Sometimes|2 · 時々',
  '3 · 대체로|3 · Mostly|3 · ほぼ達成',
  '4 · 안정|4 · Reliable|4 · 安定',
]
const mark = (n: number) => label(scale[n] ?? scale[0])
type Detail = { p: ToolProps; terms: string[]; sample: LogItem }
function Vote({ p, terms, sample, author, next }: { author: string; next: () => void } & Detail) {
  const { c, add } = context(p)
  const [r, cut] = useState<Segment>(sample.range)
  const [grades, give] = useState(terms.map(() => -1)),
    [text, write] = useState('')
  const t = c.records.find((v) => v.id === sample.take)
  if (!t || !sample.done) return null
  return (
    <>
      <strong>
        {tr(
          '이름과 이전 평가를 가렸습니다.',
          'Identity and other ratings hidden.',
          '名前と他の評価は非表示。',
        )}
      </strong>
      <ExampleRange p={p} take={t} value={r} set={cut} within={sample.range} anonymous />
      {terms.map((term, i) => (
        <Choose
          key={i}
          name={term}
          items={['—', ...scale.map(label)].map((v, k) => [String(k - 1), v])}
          value={String(grades[i])}
          set={(v) => give(grades.map((x, k) => (i === k ? +v : x)))}
        />
      ))}
      <Field
        title={tr('선택 구간 판단 근거', 'Evidence in the selected range', '選択範囲の根拠')}
        value={text}
        set={write}
      />
      <button
        className="primary"
        disabled={grades.includes(-1) || !soundRange(t, r)}
        onClick={() => {
          if (!c.book.entries?.some((e) => e.id === sample.id && e.done) || !soundRange(t, r)) return
          p.player.stop()
          if (
            add({
              tag: 'vote',
              link: sample.id,
              take: t.id,
              source: t.source,
              range: r,
              author,
              values: grades,
              text: text.trim(),
              key: sample.key,
              tempo: sample.tempo,
            })
          )
            next()
        }}
      >
        {tr('평가 저장', 'Save rating', '評価を保存')}
      </button>
    </>
  )
}
function Compare({ p, sample, terms }: Detail) {
  const { c, logs, add, listen } = context(p)
  const votes = ballots(sample, logs)
  const [consensus, write] = useState('')
  const t = c.records.find((v) => v.id === sample.take)
  if (!t || !sample.done) return null
  const versions = logs.filter((e) => e.link === sample.id && e.tag === 'agreed')
  const stats = raterStats(terms, votes)
  return (
    <div className="tool-line">
      <b>
        {tr('평가자', 'Raters', '評価者')} {votes.length} · {span(sample.range)}
      </b>
      {listen(t, sample.range, '▶ ' + tr('예시 전체', 'Full sample', '見本全体'))}
      {votes.length < 2 ? (
        <small>
          {tr(
            '두 명 이상 평가하면 항목별로 비교합니다.',
            'Two or more raters are needed.',
            '2人以上で比較。',
          )}
        </small>
      ) : (
        <>
          {stats.map((x) => (
            <details key={x.i}>
              <summary>
                {x.term} ·{' '}
                {x.rate == null ? '—' : Math.round(x.rate * 100) + '% (' + x.different + '/' + x.pairs + ')'}{' '}
                · {tr('최대 차이', 'Max gap', '最大差')} {x.pairs ? x.max : '—'}
              </summary>
              <small>
                {tr('두 단계 이상 차이', 'Gap of two or more', '2段階以上の差')} {x.wide} · {mark(0)}{' '}
                {x.unknown}
              </small>
              {x.rows.map(({ e, value }) => (
                <div className="tool-line" key={e.id}>
                  <b>
                    {e.author} · {mark(value)}
                  </b>
                  {e.text}
                  {listen(t, e.range, '▶ ' + e.author + ' · ' + span(e.range))}
                </div>
              ))}
            </details>
          ))}
          <small>
            {tr(
              '점수 차이가 큰 항목부터 표시합니다. 각 항목에서 모름을 빼고 평가자 쌍 중 점수가 다른 비율을 계산합니다.',
              'Largest gap first. Percentage of differing pairs, excluding unsure ratings per criterion.',
              '差の大きい順。不明を除いた評価者ペアのうち評価が異なる割合。',
            )}
          </small>
          <Field
            title={tr('합의한 기준과 근거', 'Agreed criterion and evidence', '合意した基準と根拠')}
            value={consensus}
            set={write}
          />
          <button
            disabled={!consensus.trim() || !stats.some((x) => x.pairs)}
            onClick={() => {
              if (
                add({
                  tag: 'agreed',
                  text: consensus.trim(),
                  value: versions.length + 1,
                  take: t.id,
                  source: t.source,
                  link: sample.id,
                  range: sample.range,
                  tempo: sample.tempo,
                  key: sample.key,
                  data: JSON.stringify(votes.map((v) => v.id)),
                })
              )
                write('')
            }}
          >
            {tr('합의 예시로 저장', 'Save agreed example', '合意した見本を保存')} · v{versions.length + 1}
          </button>
        </>
      )}
      {versions.map((e) => (
        <div key={e.id}>
          <strong>
            v{e.value} · {e.text}
          </strong>{' '}
          {listen(t, e.range, '▶ v' + e.value)}
        </div>
      ))}
    </div>
  )
}
function Panel({ p, root, hide }: { p: ToolProps; root: LogItem; hide: (v: boolean) => void }) {
  const { s } = p,
    { logs, c, go, add, take } = context(p)
  const records = c.records
  const [chosen, select] = useState(''),
    [allow, grant] = useState(false)
  const t = records.find((v) => v.id === chosen) ?? take ?? records[0]
  const { r, set, valid } = useExampleRange(t, 30, t?.id === take?.id ? p.r : undefined)
  const [page, switchTo] = useState(0)
  const [author, name] = useState(''),
    [order, queue] = useState<string[]>([])
  const samples = logs.filter(
    (e) =>
      e.link === root.id &&
      e.tag === 'sample' &&
      c.records.some((t) => t.id === e.take && soundRange(t, e.range)),
  )
  const available = samples.filter((v) => v.done)
  const terms = criteriaOf(root.text)
  const active = available.find((e) => e.id === order[0])
  const todo = available.filter(
    (x) => !ballots(x, logs).some((v) => observerKey(v.author!) === observerKey(author)),
  )
  const begin = (ids: string[]) => {
    queue(ids)
    const first = available.find((v) => v.id === ids[0])
    const audio = first && records.find((t) => t.id === first.take)
    if (first && audio) p.player.play('▶ ' + span([0, first.range[1] - first.range[0]]), [audio], first.range)
  }
  const turn = (k: number) => {
    p.player.stop()
    queue([])
    name('')
    switchTo(k)
    hide(k === 1)
    grant(false)
  }
  if (page === 1)
    return (
      <>
        <strong>
          {tr('가림 평가', 'Blind rating', 'ブラインド評価')} · v{root.value}{' '}
          {order.length ? ' · ' + tr('남은 예시', 'Left', '残り') + ' ' + order.length : ''}
        </strong>
        {active ? (
          <Vote
            p={p}
            key={active.id}
            sample={active}
            terms={terms}
            author={author.trim()}
            next={() => {
              if (order.length === 1) {
                name('')
                s.notify(tr('평가를 저장했습니다.', 'Rating saved.', '評価を保存しました。'))
              }
              begin(order.slice(1))
            }}
          />
        ) : (
          <>
            <Field title={tr('평가자 가명', 'Rater alias', '評価者の仮名')} value={author} set={name} />
            <button
              className="primary"
              disabled={!observerKey(author) || !todo.length}
              onClick={() => begin(shuffleIndices(todo.length).map((i) => todo[i].id))}
            >
              {tr('순서를 섞어 듣기', 'Listen in random order', '順番をシャッフル')} · {todo.length}
            </button>
            {!!author && !todo.length && (
              <small>
                {tr(
                  '이 가명으로 남은 평가가 없습니다.',
                  'No unrated examples for this alias.',
                  'この仮名の未評価なし。',
                )}
              </small>
            )}
          </>
        )}
        <button onClick={() => turn(0)}>
          {tr('평가 종료 · 관리로', 'End rating · manage', '評価を終了・管理に戻る')}
        </button>
      </>
    )
  return (
    <>
      <div className="tools">
        <button aria-pressed={page === 0} onClick={() => turn(0)}>
          {tr('예시 관리', 'Manage samples', '見本管理')}
        </button>
        <button className="primary" disabled={!available.length} onClick={() => turn(1)}>
          {tr('가림 평가', 'Blind rating', 'ブラインド評価')} · {available.length}
        </button>
        <button aria-pressed={page === 2} disabled={!available.length} onClick={() => turn(2)}>
          {tr('불일치와 합의', 'Differences and agreement', '相違と合意')}
        </button>
      </div>
      {page === 2 ? (
        available.map((x) => <Compare p={p} sample={x} key={x.id} terms={terms} />)
      ) : (
        <>
          <small>
            {tr(
              '동의를 받은 짧은 녹음만 등록합니다. 같은 기기에서 평가자별로 번갈아 들으세요.',
              'Register short clips with consent. Each rater takes a turn on this device.',
              '同意を得た短い例のみ。同じ端末で評価者ごとに交代。',
            )}
          </small>
          {t && r && set ? (
            <div className="tool-line">
              <Choose
                name={tr('평가할 녹음', 'Recording to rate', '評価する録音')}
                value={t.id}
                items={records.map((v) => [v.id, takeLabel(v)])}
                set={(id) => {
                  p.player.stop()
                  select(id)
                  grant(false)
                }}
              />
              <ExampleRange
                p={p}
                take={t}
                value={r}
                set={(x) => {
                  grant(false)
                  set(x)
                }}
              />
              <Check
                title={tr(
                  '이 구간의 평가 사용 동의 확인',
                  'Permission to rate this excerpt',
                  'この範囲の評価利用に同意',
                )}
                value={allow}
                set={grant}
              />
              <button
                disabled={
                  !valid || !allow || samples.some((e) => e.take === t.id && span(e.range) === span(r))
                }
                onClick={() => {
                  if (
                    add({
                      tag: 'sample',
                      link: root.id,
                      take: t.id,
                      source: t.source,
                      tempo: t.conditions?.tempo ?? 1,
                      key: t.conditions?.key ?? 0,
                      range: r,
                      done: true,
                    })
                  )
                    grant(false)
                }}
              >
                + {tr('예시 등록', 'Add sample', '見本を登録')}
              </button>
            </div>
          ) : (
            <Command
              symbol="open"
              label={tr('녹음 열기', 'Open a take', '録音を開く')}
              onClick={() => c.requestMaterial(p.id, p.r, 'records')}
            />
          )}
          {samples.map((x) => (
            <div key={x.id} className="tool-line">
              <b>
                {takeLabel(records.find((r) => r.id === x.take)!)} · {span(x.range)}
              </b>
              <Check
                title={tr('동의 유지', 'Consent active', '利用同意あり')}
                value={!!x.done}
                set={(done) => {
                  p.player.stop()
                  amend(s, x, { done })
                }}
              />
            </div>
          ))}
          {go('K03')} {go('C01')}
        </>
      )}
    </>
  )
}

export default function Agreement(p: ToolProps) {
  const { logs, b, add } = context(p)
  const [blind, hide] = useState(false)
  const [pick, select] = useState(''),
    [draft, write] = useState(guide.map(label).join('\n'))
  const roots = logs.filter((v) => v.tag === 'rubric' && criteriaOf(v.text).length)
  const root = roots.find((v) => v.id === pick) ?? roots[0]
  const criteria = criteriaOf(draft)
  return (
    <>
      {root && !blind && (
        <Choose
          name={tr('평가표 버전', 'Rubric version', '基準表の版')}
          value={root.id}
          items={roots.map((v) => [v.id, 'v' + v.value + ' · ' + criteriaOf(v.text).length])}
          set={(id) => {
            p.player.stop()
            select(id)
          }}
        />
      )}
      {root && <Panel key={root.id} p={p} root={root} hide={hide} />}
      {!blind && (
        <details key={'editor-' + (root?.id ?? 'new')} open={!root}>
          <summary>{tr('새 평가표 만들기', 'New rubric', '新しい基準表')}</summary>
          <small>
            {tr(
              '한 줄에 한 항목씩 최대 12개. 새 버전에는 예시와 점수를 이어 쓰지 않습니다.',
              'Up to 12 rows. New versions start without examples or grades.',
              '1行1項目、最大12件。新版に見本・評価は引き継ぎません。',
            )}
          </small>
          <div className="tools">
            {root && (
              <button onClick={() => write(root.text)}>
                {tr('현재 항목 복사', 'Copy current rows', '今の項目を複製')}
              </button>
            )}
            {b.tasks
              .filter((t) => t.rubric?.length)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => write(t.rubric!.map((v) => v.goal + ' · ' + v.criteria).join('\n'))}
                >
                  K03 · {t.goal}
                </button>
              ))}
          </div>
          <Field title={tr('평가할 항목', 'Criteria to rate', '評価項目')} value={draft} set={write} multi />
          <button
            disabled={!criteria.length || draft.split(/\r?\n/).filter((v) => v.trim()).length > 12}
            onClick={() => {
              p.player.stop()
              const row = add({
                tag: 'rubric',
                text: criteria.join('\n'),
                value: roots.length + 1,
                take: undefined,
                source: undefined,
              })
              if (row) select(row.id)
            }}
          >
            {tr('새 버전 저장', 'Save new version', '新版を保存')} · v{roots.length + 1}
          </button>
        </details>
      )}
    </>
  )
}
