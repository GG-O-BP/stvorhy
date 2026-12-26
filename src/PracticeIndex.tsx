import {
  ChartNoAxesCombined,
  ListMusic,
  Headphones,
  Piano,
  AudioLines,
  Speech,
  Drum,
  Music2,
  Drama,
  CalendarClock,
  GraduationCap,
  Mic,
} from 'lucide-react'
import type { CSSProperties } from 'react'
import { drills } from './audio/exercises.ts'
import { newTools } from './coach/next/registry.ts'
import { catalog, groups, label, tr } from './coach/tools/catalog.ts'
import type { Studio } from './studio.ts'

export const categoryIcons = [
  ChartNoAxesCombined,
  ListMusic,
  Headphones,
  Piano,
  AudioLines,
  Speech,
  Drum,
  Music2,
  Drama,
  CalendarClock,
  GraduationCap,
  Mic,
]

export function DrillScore({ index: n }: { index: number }) {
  const item = drills[n]
  return (
    <svg viewBox="0 0 176 48" aria-hidden="true" preserveAspectRatio="none">
      {item.seq.map((d, i) => {
        const w = 174 / item.seq.length,
          x = 1 + i * w,
          y = 38 - d * 2.5 - (n === 4 ? 14 : 0)
        return (
          <g
            key={i}
            style={{ '--attack': i / item.seq.length } as CSSProperties}
            transform={'translate(' + x + ',' + y + ')'}
          >
            {n === 5 ? (
              <path
                d={Array.from(
                  { length: 44 },
                  (_, j) => (j ? 'L' : 'M') + (j * w) / 44 + ' ' + Math.sin(j * 0.65) * 4,
                ).join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              />
            ) : (
              Array.from({ length: Math.max(2, Math.floor(w / 2.2)) }, (_, j) => {
                const u = j / Math.floor(w / 2.2)
                const r =
                  n === 4
                    ? 1 + Math.sin(u * Math.PI) ** 2 * 17
                    : n === 7
                      ? 2 + Math.sin(u * Math.PI) * (i % 2 ? 3 : 7)
                      : 1.2 + Math.sin(u * Math.PI) ** 0.6 * 3.6
                return (
                  <path
                    key={j}
                    d={'M' + u * w + ' ' + -r + 'v' + r * 2}
                    stroke="currentColor"
                    opacity={0.6 + 0.4 * Math.sin(u * Math.PI)}
                    strokeWidth={n === 7 && i % 2 ? 1 : 1.8}
                  />
                )
              })
            )}
          </g>
        )
      })}
    </svg>
  )
}
// Use the same set as the unfiltered finder. Revised entries are search aliases.
const sizes = groups.map(
  (_, group) =>
    catalog.filter((row) => row.group === group).length +
    newTools.filter((row) => row.group === group).length,
)

export function PracticeIndex({ s }: { s: Studio }) {
  return (
    <section className="directory" aria-labelledby="tool-directory">
      <h2 id="tool-directory">{tr('분석과 연습 도구', 'Analysis & practice', '分析と練習ツール')}</h2>
      <div className="directory-list">
        {[0, 2, 3, 4, 5, 6, 1, 9, 7, 8, 10, 11].map((g, i) => {
          const Icon = categoryIcons[g]
          return (
            <button
              key={g}
              data-group={g}
              style={{ '--order': i } as CSSProperties}
              aria-haspopup="dialog"
              onClick={() => {
                s.coach.category = g
                s.coach.search = ''
                s.coach.browse()
              }}
            >
              <Icon aria-hidden="true" />
              <span>{label(groups[g])}</span>
              <small aria-hidden="true">{sizes[g]}</small>
            </button>
          )
        })}
      </div>
    </section>
  )
}
