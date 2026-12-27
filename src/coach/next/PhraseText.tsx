import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { ToolProps } from '../tools/shared.tsx'
import type { Slot } from './mora.ts'
import type { Cue } from '../../audio/core.ts'
import { reading } from '../../audio/kana.ts'
import { Check, type Props } from '../fields.tsx'
import { label, tr } from '../tools/catalog.ts'
import { japaneseCue } from './jpReview.ts'

const hints = {
  ruby: '후리가나 표시|Show furigana|ふりがなを表示',
  roman: '로마자 표시|Show romaji|ローマ字を表示',
  ko: '한글 독음 표시|Show Hangul|ハングル読みを表示',
  meaning: '한국어 뜻 표시|Show Korean meaning|韓国語の意味を表示',
}
export function ReadingDisplay({ s }: Props) {
  const options = s.prefs.jpHints
  return (
    <details className="jp-display">
      <summary>{tr('독음과 뜻 표시', 'Readings and meanings', '読みと意味の表示')}</summary>
      <div className="jp-options">
        {(Object.keys(hints) as (keyof typeof hints)[]).map((k) => (
          <Check
            key={k}
            title={label(hints[k])}
            value={options[k]}
            set={(on) => s.set({ jpHints: { ...options, [k]: on } })}
          />
        ))}
      </div>
      <small>
        {tr(
          '이 기기의 소절 미리보기와 복습에 적용됩니다.',
          'Applies to phrase previews and review on this device.',
          'この端末の一節のプレビューと復習に適用します。',
        )}
      </small>
    </details>
  )
}
export function PhraseText({ s, cues, readings }: Props & { cues: Cue[]; readings?: boolean }) {
  const options = s.prefs.jpHints
  const rows = cues.map((cue) => ({ cue, ja: japaneseCue(cue), r: reading(cue) }))
  const roman =
    (readings ?? options.roman)
      ? rows
          .map(({ cue, ja, r }) => (ja ? r.roman : cue.text))
          .join(' ')
          .trim()
      : ''
  const ko =
    (readings ?? options.ko)
      ? rows
          .map(({ cue, ja, r }) => (ja ? r.ko : (cue.readingKo ?? '')))
          .join(' ')
          .trim()
      : ''
  const meaning = options.meaning
    ? cues
        .map((x) => x.meaning)
        .join(' ')
        .trim()
    : ''
  return (
    <>
      <strong lang="ja">
        {rows.map(({ cue, ja, r }, i) => {
          const text = cue.original || (ja ? r.kana : '') || cue.text
          const furigana = ja && options.ruby ? cue.kana || (cue.original ? r.kana : '') : ''
          return furigana && (readings === undefined || furigana !== text) ? (
            <ruby key={i}>
              {text}
              <rt>{furigana}</rt>
            </ruby>
          ) : (
            <span key={i}>{text}</span>
          )
        })}
      </strong>
      {(roman || ko) && (
        <p>
          {roman && <span lang="ja-Latn">{roman}</span>}
          {roman && ko ? ' · ' : ''}
          {ko && <span lang="ko">{ko}</span>}
        </p>
      )}
      {meaning && <small lang="ko">{meaning}</small>}
    </>
  )
}

// Wrap at the words already supplied by the singer or the phrase score.
// Keep the same flat time order for the playhead, keyboard and selection.
function byWord(slots: Slot[], button: (q: Slot, i: number) => ReactNode) {
  const words = new Map<number, ReactNode[]>()
  slots.forEach((q, i) => {
    const group = words.get(q.index) ?? []
    group.push(button(q, i))
    words.set(q.index, group)
  })
  return Array.from(words, ([index, buttons]) => (
    <div className="jp-word" key={index}>
      {buttons}
    </div>
  ))
}

// A mora row is one Tab stop, even for a custom 96-mora phrase. Exploration
// with the arrow keys must never seek, play or change the practice selection.
export function MoraStrip({
  cursor,
  slots,
  active,
  preview,
  children,
}: {
  cursor: RefObject<HTMLDivElement | null>
  slots: Slot[]
  active?: Slot
  preview?: boolean
  children: (q: Slot, i: number, keys: { tabIndex: number; onFocus: () => void }) => ReactNode
}) {
  const [within, setWithin] = useState<number>()
  const anchor = within !== undefined && slots[within] ? slots[within] : (active ?? slots[0])
  const hint = tr('← → 이동 · Enter 선택', '← → Move · Enter Select', '← → 移動 · Enter 決定')
  return (
    <>
      <div
        className={preview ? 'jp-units jp-preview' : 'jp-units'}
        ref={cursor}
        role={slots.length ? 'toolbar' : undefined}
        aria-label={
          preview
            ? tr('모라 앞뒤를 건반으로 듣기', 'Hear morae in context on piano', '前後のモーラを鍵盤で聴く')
            : tr('모라 고르기', 'Select a mora', 'モーラを選ぶ')
        }
        aria-description={hint}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setWithin(undefined)
        }}
        onKeyDown={(e) => {
          if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.nativeEvent.isComposing) return
          const buttons = e.currentTarget.querySelectorAll('button')
          const i = Array.from(buttons).indexOf(e.target as HTMLButtonElement)
          if (i < 0) return
          let to: number
          switch (e.key) {
            case 'ArrowLeft':
              to = Math.max(0, i - 1)
              break
            case 'ArrowRight':
              to = Math.min(buttons.length - 1, i + 1)
              break
            case 'Home':
              to = 0
              break
            case 'End':
              to = buttons.length - 1
              break
            default:
              return
          }
          e.preventDefault()
          buttons[to].focus()
        }}
      >
        {byWord(slots, (q, i) =>
          children(q, i, { tabIndex: q === anchor ? 0 : -1, onFocus: () => setWithin(i) }),
        )}
      </div>
      <small className="jp-key-hint" aria-hidden="true">
        {hint}
      </small>
    </>
  )
}

// Playback progress and the user's selected mora are independent. Paint
// just the two changed buttons. Draft spacing isn't an acoustic anchor.
export function useMoraCursor(
  player: ToolProps['player'],
  slots: Pick<Slot, 'origin' | 'range'>[],
  gap?: number,
) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const strip = ref.current
    if (!strip || !player.playing || !slots.length) return
    const buttons = strip.querySelectorAll('button')
    let active: Element | undefined
    let frame = 0
    const update = () => {
      const t = player.sourceTime(gap)
      const i =
        t == null ? -1 : slots.findIndex((q) => q.origin !== 'draft' && t >= q.range[0] && t < q.range[1])
      const next = i < 0 ? undefined : buttons[i]
      if (active !== next) {
        active?.removeAttribute('aria-current')
        active = next
        active?.setAttribute('aria-current', 'step')
      }
      frame = requestAnimationFrame(update)
    }
    update()
    return () => {
      cancelAnimationFrame(frame)
      active?.removeAttribute('aria-current')
    }
  }, [slots, player, gap])
  return ref
}
