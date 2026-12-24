import { Command } from '../../Command.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Props } from '../fields.tsx'
import { label, title, tr } from '../tools/catalog.ts'
import { AddScore, context, span, usePlayer, type ToolProps } from '../tools/shared.tsx'
import { piano } from '../piano.ts'
import { originals } from './originals.ts'
import { symptoms, examples, companions, suggestPhrase } from './finder.ts'
import { activityById, type Requirement } from './registry.ts'

const requirements: Record<Requirement, string> = {
  any: '자료 없이 시작|No file needed|素材なしで開始',
  voice: '내 녹음|A recording|自分の録音',
  class: '강사와 수업 자료|Class materials|授業の資料',
  guide: '가이드 선율|Guide melody|ガイドの旋律',
  lyrics: '시간이 있는 가사|Timed lyrics|時刻付き歌詞',
  pair: '비교할 녹음|Takes to compare|比較する録音',
  audio: '소리 파일|Audio|音声',
  sheet: '악보|Score|楽譜',
}
export function RequirementText({ id }: { id: string }) {
  const row = activityById.get(id)
  return row ? <small>{label(requirements[row.need])}</small> : null
}
export function Related({ s, id }: Props & { id: string }) {
  const ref = useRef<HTMLElement>(null)
  const items = companions(id)
  // A lazy panel may offer some of the same routes after a selection changes.
  // Keep each destination at its point of use, with only the rest in the footer.
  useLayoutEffect(() => {
    const nav = ref.current,
      panel = nav?.parentElement
    if (!nav || !panel) return
    const update = () => {
      const used = new Set(
        Array.from(panel.querySelectorAll<HTMLElement>('[data-related]'), (v) => v.dataset.related),
      )
      const links = nav.querySelectorAll<HTMLButtonElement>('button')
      links.forEach((b) => (b.hidden = used.has(b.dataset.destination)))
      nav.hidden = Array.from(links).every((b) => b.hidden)
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(panel, { subtree: true, childList: true, attributeFilter: ['data-related'] })
    return () => observer.disconnect()
  }, [id])
  return !items.length ? null : (
    <nav ref={ref} className="next-related" aria-label={tr('연결된 도구', 'Related tools', '関連ツール')}>
      <details>
        <summary>{tr('관련 도구', 'Related tools', '関連ツール')}</summary>
        <div className="tools">
          {items.map((x) => (
            <button key={x} data-destination={x} onClick={() => s.coach.browse(x)}>
              {title(x)}
            </button>
          ))}
        </div>
      </details>
    </nav>
  )
}
export function FindHelp({ s, q, search }: Props & { q: string; search: (q: string) => void }) {
  const { play, stop, playing } = usePlayer(s)
  const c = s.coach
  useEffect(() => () => stop(), [q])
  if (!q.trim())
    return (
      <div className="hint-chips">
        {examples.map((x) => (
          <button key={x} onClick={() => search(label(x))}>
            {label(x)}
          </button>
        ))}
      </div>
    )
  return (
    <>
      {symptoms(q).map((d) => {
        const preview = d.id === 'JP' ? originals[suggestPhrase(q).index] : undefined
        const t = d.issue
          ? c.records.find(
              (v) => v.role === '수강생' && v.observation?.issues?.some((x) => x.kind === d.issue),
            )
          : undefined
        const issue = t?.observation?.issues?.find((x) => x.kind === d.issue)
        const attend = async () => {
          stop()
          if (d.id === 'JP') c.drafts.set('requested-title', q)
          if (!t || !issue) return c.browse(d.id)
          if (t.id !== s.current?.id) await s.recall(t)
          if (s.current?.id === t.id)
            c.browse(d.id, [Math.max(0, issue.start - 0.2), Math.min(s.duration, issue.end + 0.2)])
        }
        const sample = () => {
          if (playing === d.id) return stop()
          const audio = piano(
            [0, 1, 2, 3].map((i) => ({
              note: i === 3 && d.issue === 'pitch' ? 59 : 60,
              start: 0.05 + i * 0.56 + (i === 3 && d.issue === 'rhythm' ? 0.18 : 0),
              end: 0.49 + i * 0.56,
            })),
            d.id,
            s.prefs.a4,
          )
          play(d.id, [audio.guide!], [0, audio.duration])
        }
        return (
          <section className="next-match search-match" aria-label={label(d.label)} key={d.id}>
            <b>{label(d.label)}</b>
            {preview && <strong lang="ja">すとぷり · {preview[0]}</strong>}
            <small>
              {label(requirements[d.need])} · {label(d.next)}
            </small>
            <div className="tools">
              {d.issue && d.issue !== 'hold' && (
                <button
                  onClick={sample}
                  aria-pressed={playing === d.id}
                  aria-label={
                    label(d.label) +
                    ' · ' +
                    (playing === d.id
                      ? tr('중지', 'Stop', '停止')
                      : tr('합성 예시', 'Synth example', '合成例'))
                  }
                >
                  {playing === d.id ? '■' : '▶'} {tr('합성 예시', 'Synth example', '合成例')}
                </button>
              )}
              <div className="tool-links direct-open">
                <button data-open={d.id} className="primary" onClick={() => void attend().catch(s.error)}>
                  {title(d.id)} →
                </button>
              </div>
            </div>
            {t && issue && (
              <small>
                {tr('최근 구간', 'Recent issue', '最近の箇所')} · {t.title} {span([issue.start, issue.end])}
              </small>
            )}
          </section>
        )
      })}
    </>
  )
}

export function SearchHelp({ s }: ToolProps) {
  const [q, set] = useState(
    tr('후렴만 가면 자꾸 처져요', 'Flat pitch or late beat', '音程が低い・リズムが遅れる'),
  )
  const results = () => {
    s.coach.search = q
    s.coach.category = -1
    s.coach.browse()
  }
  return (
    <>
      <label>
        {tr('어떤 점이 어렵나요?', 'What is difficult?', '悩んでいることは？')}
        <input
          type="search"
          value={q}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              results()
            }
          }}
        />
      </label>
      <FindHelp s={s} q={q} search={set} />
      <p>
        <small>
          {tr(
            '곡명이나 어려운 소리로도 찾을 수 있어요. ‘청춘초콜릿’, ‘촉음’, ‘박자 밀림’으로 검색해 보세요.',
            'Try a song title, sound or difficulty, such as 青春チョコレート, っ or late beat.',
            '曲名や難しい音でも探せます。「青春チョコレート」「促音」「リズムが遅れる」などを入力してください。',
          )}
        </small>
      </p>
      <button onClick={results}>
        {tr('관련 도구 모두 보기', 'All related tools', '関連ツールをすべて見る')}
      </button>
    </>
  )
}
export function Materials(p: ToolProps) {
  const { s, r } = p,
    { c, song, go } = context(p)
  const link = c.reconnect
  if (link)
    return (
      <>
        <strong>
          {link.name} → {song.name}
        </strong>
        <p>
          {tr(
            '다른 곡을 열었습니다. 이 곡의 구간으로 연습을 이어갈까요?',
            'A different song is open. Continue with this selection?',
            '別の曲を開きました。この曲の区間で続けますか？',
          )}
        </p>
        {link.question && (
          <p>
            {tr('작성하던 질문', 'Draft question', '書きかけの質問')} · {link.question}
          </p>
        )}
        <div className="tools">
          <button className="primary" onClick={() => c.resumeMaterial(link, r)}>
            {title(link.id)} →
          </button>
          <Command
            symbol="open"
            label={tr('곡만 열기', 'Just open the song', '曲のみ開く')}
            onClick={() => {
              c.reconnect = undefined
              s.open(null)
            }}
          />
        </div>
      </>
    )
  return (
    <>
      <p>
        {tr(
          '같은 곡에 자료를 추가하면 고른 구간과 가사를 유지합니다.',
          'Add a score without losing the current selection or lyrics.',
          '楽譜追加時も選択した範囲と歌詞を保持します。',
        )}
      </p>
      <div className="tools">
        <AddScore />
        {s.hasAudio && <AddScore lyrics />}
        <Command
          symbol="import"
          label={tr('곡 불러오기', 'Import song', '曲を読込')}
          onClick={() => c.requestMaterial(p.id, r, 'import')}
        />
        {go('JP')}
        {go('F07')}
      </div>
    </>
  )
}
