import { ui, term } from './i18n/index.ts'
import { views, viewNames, type View } from './charts/layout.ts'
import { deferred } from './deferred.tsx'
import type { Studio } from './studio.ts'

export const spectrum = deferred(() => import('./expert.tsx'))
export const tract = deferred(() => import('./tract/Tract.tsx'))

// Keep the same silhouette in the live selector, shortcuts, and movie formats.
// A stepped contour, a waveform, and both on a shared vertical playhead.
export function ViewIcon({ layout }: { layout: View }) {
  if (layout === 'tract')
    return (
      <svg
        className="view-icon"
        viewBox="0 0 48 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 28v-5C2 13 9 2 19 2q8 0 9 8l3.5 5-3.5 1v2h-5l4.5 3v2q0 3-4 3H21v2" />
        <path d="M21 16c-3 0-5 2-5 5v3M35 12q4 4 0 8M40 8q8 8 0 16" />
      </svg>
    )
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
  const select = (view: View) => {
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
      {views.map((id, i) => (
        <button
          key={id}
          role="tab"
          id={'view-' + id}
          aria-controls="analysis"
          title={term(viewNames[id])}
          aria-label={term(viewNames[id])}
          aria-selected={s.layout === id}
          tabIndex={s.layout === id ? 0 : -1}
          onPointerEnter={id === 'spectrum' ? spectrum.prepare : id === 'tract' ? tract.prepare : undefined}
          onFocus={id === 'spectrum' ? spectrum.prepare : id === 'tract' ? tract.prepare : undefined}
          onClick={() => select(id)}
          onKeyDown={(e) => {
            const count = views.length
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
            select(views[index])
            document.getElementById('view-' + views[index])?.focus()
          }}
        >
          <ViewIcon layout={id} />
        </button>
      ))}
    </div>
  )
}
