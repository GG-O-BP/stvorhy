import {
  ArrowUpRight,
  ChevronRight,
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
  ListTree,
  Dumbbell,
  GraduationCap,
  Mic,
} from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { drills } from './audio/exercises.ts'
import { newTools } from './coach/next/registry.ts'
import { catalog, groups, label, tr } from './coach/tools/catalog.ts'
import { ui, term } from './i18n/index.ts'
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

type Props = { s: Studio }
const stagger = (i: number) => ({ '--order': i }) as CSSProperties
export function PracticeIndex({ s }: Props) {
  const [tools, showTools] = useState(false)
  return (
    <>
      <div className="index-switch" data-tools={tools} role="group" aria-label={ui('연습 도구')}>
        <button aria-pressed={!tools} onClick={() => showTools(false)}>
          <Dumbbell aria-hidden="true" />
          {tr('기본 훈련', 'Drills', '基本練習')}
        </button>
        <button aria-pressed={tools} onClick={() => showTools(true)}>
          <ListTree aria-hidden="true" />
          {tr('분야별 도구', 'Categories', '分野別')}
        </button>
        <button
          title={tr('모든 도구', 'All tools', 'すべてのツール')}
          aria-label={tr('모든 도구', 'All tools', 'すべてのツール')}
          onClick={() => browseGroup(s, -1)}
        >
          <ArrowUpRight />
        </button>
      </div>
      <DrillList s={s} />
      <Directory s={s} />
    </>
  )
}

export function DrillList({ s }: Props) {
  return (
    <section className="drill-index" aria-label={ui('트레이닝 선택')}>
      <div className="index-heading">
        <h2>{ui('트레이닝')}</h2>
        <button
          title={tr('전체 훈련', 'All drills', 'すべての練習')}
          aria-label={tr('전체 훈련', 'All drills', 'すべての練習')}
          onClick={() => s.coach.show('훈련')}
        >
          <ArrowUpRight />
        </button>
      </div>
      <div className="drill-list">
        {drills.map((item, i) => (
          <button
            key={i}
            aria-label={term(item.name) + ' · ' + tr('연습 설정', 'Set up drill', '練習設定')}
            onClick={() => {
              s.trainingDrill = i
              s.open('training')
            }}
            aria-haspopup="dialog"
            style={stagger(i)}
          >
            <small aria-hidden="true">{String(i + 1).padStart(2, '0')}</small>
            <span>{term(item.name)}</span>
            <DrillScore index={i} />
            <ChevronRight aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="course-links">
        <div className="jp-start">
          <button onClick={() => s.coach.browse('JP')}>
            <i lang="ja" aria-hidden="true">
              あ
            </i>
            {tr('일본어 가창 트레이너', 'Japanese singing', '日本語の歌')}
          </button>
        </div>
        <button onClick={() => s.coach.browse('CV')}>
          <Drama />
          {tr('캬라보 가창', 'Character voice', 'キャラボ歌唱')}
        </button>
      </div>
    </section>
  )
}

function browseGroup(s: Studio, i: number) {
  s.coach.category = i
  s.coach.search = ''
  s.coach.browse()
}

function Directory({ s }: Props) {
  return (
    <section className="directory">
      <div className="index-heading">
        <h2>{tr('분석과 연습 도구', 'Analysis & practice', '分析と練習ツール')}</h2>
        <button
          title={tr('모든 도구', 'All tools', 'すべてのツール')}
          aria-label={tr('모든 도구', 'All tools', 'すべてのツール')}
          onClick={() => browseGroup(s, -1)}
        >
          <ArrowUpRight />
        </button>
      </div>
      <div className="directory-list">
        {[0, 2, 3, 4, 5, 6, 1, 9, 7, 8, 10, 11].map((g, i) => {
          const Icon = categoryIcons[g]
          return (
            <button
              key={g}
              data-group={g}
              style={stagger(i)}
              aria-haspopup="dialog"
              onClick={() => browseGroup(s, g)}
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
