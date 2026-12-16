import { term } from '../i18n/index.ts'
import type { ReactNode } from 'react'
import type { Studio } from '../studio.ts'
export type Props = { s: Studio }
export function Box({ title, children, detail }: { title: string; children: ReactNode; detail?: string }) {
  return (
    <section className="coach-box">
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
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
        defaultValue={+value.toFixed(3)}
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
export function Check({ title, value, set }: { title: string; value: boolean; set: (v: boolean) => void }) {
  return (
    <label className="coach-check">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
      {title}
    </label>
  )
}
