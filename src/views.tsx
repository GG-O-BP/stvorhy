import { ui, term } from './i18n/index.ts'
import { layouts, layoutNames, type Layout } from './charts/layout.ts'
import { deferred } from './deferred.tsx'
import type { Studio } from './studio.ts'

export const spectrum = deferred(() => import('./expert.tsx'))

// Keep the same silhouette in the live selector, shortcuts, and movie formats.
// A stepped contour, a waveform, and both on a shared vertical playhead.
export function ViewIcon({ layout }: { layout: Layout }) {
  const both = layout === 'combined'
  return (
    <svg
      className="view-icon"
      viewBox="0 0 48 30"
      stroke="currentColor"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {layout !== 'spectrum' && (
        <g transform={both ? 'translate(0,-.4) scale(1 .53)' : undefined}>
          <path
            d="M2 23H10Q13 23 14 19L15 16Q16 13 19 13H23C25 13 26 5 29 5H34C37 5 38 16 41 16H46"
            strokeWidth={both ? 4 : 2.8}
          />
          <circle cx="31" cy="5" r="3.1" fill="currentColor" stroke="none" />
        </g>
      )}
      {layout !== 'pitch' && (
        <g strokeWidth="2.45">
          {[1, 3, 6, 4, 9, 13, 8, 4, 2, 5, 8, 6, 3, 1].map((size, i) => {
            const h = both ? size * 0.5 : size,
              x = 2.5 + i * 3.3,
              y = both ? 22 : 15
            return <path key={i} d={'M' + x + ' ' + (y - h) + 'v' + h * 2} />
          })}
        </g>
      )}
      {both && <path d="M31 2v26" strokeWidth="1.5" opacity=".65" />}
    </svg>
  )
}

export function ViewTabs({ s }: { s: Studio }) {
  const select = (view: Layout) => {
    s.layout = view
    s.emit()
  }
  return (
    <div
      className="view-tabs"
      data-active={s.layout}
      role="tablist"
      aria-orientation="horizontal"
      aria-label={ui('그래프 보기')}
    >
      {layouts.map((id, i) => (
        <button
          key={id}
          role="tab"
          id={'view-' + id}
          aria-controls="analysis"
          title={term(layoutNames[id])}
          aria-label={term(layoutNames[id])}
          aria-selected={s.layout === id}
          tabIndex={s.layout === id ? 0 : -1}
          onPointerEnter={id === 'spectrum' ? spectrum.prepare : undefined}
          onFocus={id === 'spectrum' ? spectrum.prepare : undefined}
          onClick={() => select(id)}
          onKeyDown={(e) => {
            const count = layouts.length
            const index = {
              ArrowDown: (i + 1) % count,
              ArrowUp: (i + count - 1) % count,
              ArrowRight: (i + 1) % count,
              ArrowLeft: (i + count - 1) % count,
              Home: 0,
              End: count - 1,
            }[e.key]
            if (index == null) return
            e.preventDefault()
            select(layouts[index])
            document.getElementById('view-' + layouts[index])?.focus()
          }}
        >
          <ViewIcon layout={id} />
        </button>
      ))}
    </div>
  )
}
