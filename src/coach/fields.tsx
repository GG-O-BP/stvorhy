import { term } from '../i18n/index.ts'
import { createContext, useContext, type ReactNode } from 'react'
import type { Studio } from '../studio.ts'
export type Props = { s: Studio }
// Keep work in progress mounted, including unsaved scores and browser file inputs.
// Each page remembers its expanded sections only for the current profile session.
export const SectionList = createContext<Studio['coach'] | null>(null)
export function revealSection(target: HTMLElement | null) {
  const section = target?.closest<HTMLDetailsElement>('details.coach-fold')
  if (section) section.open = true
}
export function Box({
  title,
  children,
  detail,
  collapsible,
  locked,
}: {
  title: string
  children: ReactNode
  detail?: string
  collapsible?: boolean
  locked?: boolean
}) {
  const coach = useContext(SectionList)
  const content = (
    <>
      {detail && <p>{detail}</p>}
      {children}
    </>
  )
  // Take review opens straight onto the selected recording. Only the
  // secondary reports opt into folding on that page.
  if (coach && (collapsible ?? coach.page !== '복습')) {
    const key = 'section-' + coach.page + '-' + title
    return (
      <details
        className="coach-box coach-fold"
        open={coach.drafts.has(key)}
        onToggle={(event) => {
          if (event.currentTarget.open) coach.drafts.set(key, '1')
          else {
            coach.drafts.delete(key)
            event.currentTarget
              .querySelectorAll<HTMLMediaElement>('audio, video')
              .forEach((media) => media.pause())
          }
        }}
      >
        <summary aria-disabled={locked || undefined} onClick={locked ? (e) => e.preventDefault() : undefined}>
          <h3>{title}</h3>
        </summary>
        <div className="coach-content">
          <SectionList.Provider value={null}>{content}</SectionList.Provider>
        </div>
      </details>
    )
  }
  return (
    <section className="coach-box">
      <h3>{title}</h3>
      {content}
    </section>
  )
}
export function Field({
  title,
  value,
  set,
  multi = false,
}: {
  title: string
  value: string
  set: (v: string) => void
  multi?: boolean
}) {
  return (
    <label>
      {title}
      {multi ? (
        <textarea rows={2} value={value} onChange={(e) => set(e.target.value)} />
      ) : (
        <input maxLength={300} value={value} onChange={(e) => set(e.target.value)} />
      )}
    </label>
  )
}
export function Num({
  title,
  value,
  set,
  min,
  max,
  step = 1,
}: {
  title: string
  value: number
  set: (n: number) => void
  min: number
  max: number
  step?: number
}) {
  return (
    <label>
      {title}
      <input
        key={value}
        type="number"
        min={min}
        max={max}
        step={step}
        defaultValue={+value.toFixed(step < 0.001 ? 6 : 3)}
        onBlur={(e) => {
          const n = e.target.valueAsNumber
          if (Number.isFinite(n) && n >= min && n <= max && (step < 1 || Number.isInteger(n))) set(n)
          else e.target.value = String(value)
        }}
      />
    </label>
  )
}
export function Pick({
  title,
  value,
  set,
  items,
}: {
  title: string
  value: string
  set: (v: string) => void
  items: string[]
}) {
  return (
    <label>
      {title}
      <select aria-label={title} value={value} onChange={(e) => set(e.target.value)}>
        {items.map((v) => (
          <option value={v} key={v}>
            {term(v)}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Check({
  title,
  value,
  set,
  disabled,
}: {
  disabled?: boolean
  title: string
  value: boolean
  set: (v: boolean) => void
}) {
  return (
    <label className="coach-check">
      <input type="checkbox" disabled={disabled} checked={value} onChange={(e) => set(e.target.checked)} />
      {title}
    </label>
  )
}
