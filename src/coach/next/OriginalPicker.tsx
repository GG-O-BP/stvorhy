import { useId, useState, useRef } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { parseKana } from '../../audio/kana.ts'
import { tr, label } from '../tools/catalog.ts'
import { originals } from './originals.ts'
import { examples } from './stpr.ts'

const topics = {
  all: '소리로 찾기|By sound|音で探す',
  stop: '촉음 っ|Closure っ|促音 っ',
  nasal: '비음 ん|Nasal ん|撥音 ん',
  long: '장음 ー|Long ー|長音 ー',
  glide: '요음 ゃゅょ|Glide ゃゅょ|拗音 ゃゅょ',
} as const
export type Topic = keyof typeof topics
const kinds = Object.keys(topics) as Topic[]
// Look at the sung excerpt, not at the song title or the exercise label.
const units = examples.map(
  (e) => new Set(e.words.flatMap(([, kana, , sung]) => parseKana(sung || kana).map((x) => x.kind))),
)
export const hasSound = (i: number, kind: Topic) => kind === 'all' || units[i]?.has(kind)
const choices = (kind: Topic) => examples.flatMap((_, i) => (hasSound(i, kind) ? [i] : []))

export function OriginalPicker({
  index,
  topic,
  choose,
}: {
  index: number
  topic: Topic
  choose: (song: number, topic: Topic) => void
}) {
  const [open, show] = useState(false)
  const filter = useRef<HTMLButtonElement>(null)
  const matching = choices(topic)
  const position = matching.indexOf(index)
  const name = tr('스토푸리 오리지널', 'Strawberry Prince originals', 'すとぷりオリジナル')
  const target = useId()
  const topicId = useId()
  const current = useId()
  const move = (by: number) => choose(matching[(position + by + matching.length) % matching.length], topic)
  return (
    <div
      className="jp-songs"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          show(false)
          filter.current?.focus()
        }
      }}
    >
      <div className="jp-catalog">
        <label htmlFor={target}>
          {name} · {position + 1} / {matching.length}
        </label>
        <button
          type="button"
          className="jp-filter"
          ref={filter}
          aria-expanded={open}
          aria-controls={open ? topicId : undefined}
          data-filtered={topic !== 'all' || undefined}
          onClick={() => show(!open)}
        >
          {label(topics[topic])}
          <ChevronDown aria-hidden />
        </button>
      </div>
      {open && (
        <div
          className="jp-topics"
          id={topicId}
          role="group"
          aria-label={tr('연습할 소리', 'Practice sound', '練習する音')}
        >
          {kinds.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === topic}
              onClick={() => {
                const next = choices(key)
                choose(next.includes(index) ? index : next[0], key)
                show(false)
                filter.current?.focus({ preventScroll: true })
              }}
            >
              {key === 'all' ? tr('전체', 'All', 'すべて') : label(topics[key])}{' '}
              <small>{choices(key).length}</small>
            </button>
          ))}
        </div>
      )}
      <select
        id={target}
        aria-label={name}
        aria-describedby={current}
        value={index}
        onChange={(e) => choose(Number(e.target.value), topic)}
      >
        {matching.map((i) => (
          <option key={i} value={i}>
            {examples[i].name}
            {tr(' · ' + originals[i][1].split(' ')[0], '', '')}
          </option>
        ))}
      </select>
      <div className="jp-step">
        <button type="button" aria-label={tr('이전 곡', 'Previous song', '前の曲')} onClick={() => move(-1)}>
          <ChevronLeft aria-hidden />
        </button>
        <strong id={current} aria-live="polite" aria-atomic="true">
          <span className="sr-only">
            {position + 1} / {matching.length} · <span lang="ja">{examples[index].name}</span> ·{' '}
          </span>
          {label(examples[index].focus)}
        </strong>
        <button type="button" aria-label={tr('다음 곡', 'Next song', '次の曲')} onClick={() => move(1)}>
          <ChevronRight aria-hidden />
        </button>
      </div>
    </div>
  )
}
