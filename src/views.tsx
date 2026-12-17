import { ui, term } from './i18n/index.ts'
import { layouts, layoutNames, type Layout } from './charts/layout.ts'
import { deferred } from './deferred.tsx'
import type { Studio } from './studio.ts'

export const spectrum = deferred(() => import('./expert.tsx'))

// The marks are miniature versions of the plots, also used in the export picker.
export function ViewIcon({ layout }: { layout: Layout }) {
  return (
    <svg
      className="view-icon"
      viewBox="0 0 36 26"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {layout === 'pitch' ? (
        <>
          <path d="M2 12h6c4 0 3-9 7-9h4c3 0 3 6 6 6h9" />
          <circle fill="currentColor" cx="25" cy="9" r="1.7" />
          <path className="view-detail" d="M3 23v-4m5 4v-6m5 6v-9m5 9v-7m5 7v-4m5 4v-6m5 6v-5" />
        </>
      ) : layout === 'spectrum' ? (
        <>
          <path className="view-detail" d="M3 4h5m6 0h6m5 0h8M3 8h8m5 0h8m4 0h5M3 12h4m4 0h10m5 0h7" />
          <path d="M2 19h3m3-2v4m3-6v8m3-7v6m3-4v2m3-3v4m3-7v10m3-8v6m3-5v4m3-2h2" />
        </>
      ) : (
        <>
          <path d="M2 10h3c3 0 2-7 5-7h2c2 0 2 5 4 5" />
          <path
            className="view-detail"
            d="M21 10V7m4 3V3m4 7V5m4 5V6M2 16h4m4 0h6M2 20h7m4 0h3M2 24h3m4 0h6"
          />
          <path d="M20 20h1m3-3v6m3-8v10m3-7v4m3-3v2" />
        </>
      )}
    </svg>
  )
}

export function ViewTabs({ s }: { s: Studio }) {
  const select = (view: Layout) => {
    s.layout = view
    s.emit()
  }
  return (
    <div className="view-tabs" role="tablist" aria-label={ui('그래프 보기')}>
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
