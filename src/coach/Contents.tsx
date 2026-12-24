import { useLayoutEffect, useRef, useState } from 'react'
import { ui } from '../i18n/index.ts'

export function sectionTargets(root: Element) {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      '.coach-box > h3, .tool-title h3, .tool-detail h4, .jp-material > summary, .jp-more > summary, .next-shelf > summary, .coach-fold > summary',
    ),
  ).filter((h) => h.getClientRects().length && h.getAttribute('aria-disabled') !== 'true')
}
export function jumpToSection(target: HTMLElement) {
  if (!target.isConnected) return
  if (target.matches('summary') && target.parentElement instanceof HTMLDetailsElement)
    target.parentElement.open = true
  else target.tabIndex = -1
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'start' })
}

// Build from the same mounted sections as the compact list. Each chapter
// scrolls to the original form, so unsaved fields and media keep their state.
export function Contents() {
  const root = useRef<HTMLElement>(null)
  const [items, change] = useState<{ target: HTMLElement; title: string }[]>([])
  useLayoutEffect(() => {
    const coach = root.current?.closest('.coach')
    const scroller = coach?.closest('.dialog-body')
    if (!coach || !scroller) return
    const large = matchMedia('(min-width:1080px) and (min-height:625px)')
    let frame = 0
    const current = () => {
      if (!large.matches) return
      const axis = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.28
      const links = root.current?.querySelectorAll('button')
      if (!links?.length) return
      const headings = sectionTargets(coach)
      let n = 0
      for (let i = 0; i < headings.length; i++) {
        if (headings[i].getBoundingClientRect().top > axis) break
        n = i
      }
      links.forEach((el, i) => {
        if (i === n && !el.hasAttribute('aria-current')) {
          el.setAttribute('aria-current', 'location')
          const rail = root.current!
          if (
            el.offsetTop < rail.scrollTop ||
            el.offsetTop + el.clientHeight > rail.scrollTop + rail.clientHeight
          )
            rail.scrollTop = el.offsetTop - rail.clientHeight / 2
        }
        if (i !== n) el.removeAttribute('aria-current')
      })
    }
    const refresh = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const rows = large.matches
          ? sectionTargets(coach).map((target) => ({
              target,
              title: target.dataset.jumpLabel ?? target.textContent ?? '',
            }))
          : []
        change((old) =>
          old.length === rows.length &&
          rows.every((r, i) => old[i].target === r.target && old[i].title === r.title)
            ? old
            : rows,
        )
        frame = requestAnimationFrame(current)
      })
    }
    const resize = new ResizeObserver(refresh)
    resize.observe(coach)
    scroller.addEventListener('scroll', current, { passive: true })
    large.addEventListener('change', refresh)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', current)
      large.removeEventListener('change', refresh)
    }
  }, [])
  return (
    <aside ref={root} className="chapter-nav" aria-label={ui('현재 화면의 도구')}>
      {items.map(({ target, title }, i) => (
        <button key={i} onClick={() => jumpToSection(target)}>
          <small>{String(i + 1).padStart(2, '0')}</small>
          <span>{title}</span>
        </button>
      ))}
    </aside>
  )
}
