import { useEffect } from 'react'

// Touch users can read an unfamiliar symbol before choosing it. A brief tap
// still goes directly to the native button, as do all playback stop actions.
export function useIconHints() {
  useEffect(() => {
    const hint = document.createElement('span')
    hint.className = 'icon-hint'
    hint.setAttribute('aria-hidden', 'true')
    let timer = 0,
      x = 0,
      y = 0
    let pressed: HTMLButtonElement | null = null
    let preview: HTMLButtonElement | null = null
    function clear() {
      clearTimeout(timer)
      hint.remove()
      pressed = null
      preview = null
    }
    function down(e: PointerEvent) {
      clear()
      if (e.pointerType !== 'touch' || !e.isPrimary || !(e.target instanceof Element)) return
      const control = e.target.closest<HTMLButtonElement>('button[title]:enabled')
      if (
        !control ||
        control.textContent?.trim() ||
        !control.querySelector('svg,i') ||
        control.matches(
          '.record-btn.recording,.monitor-key[aria-pressed=true],.play,.live-stop,[data-command=stop]',
        )
      )
        return
      pressed = control
      x = e.clientX
      y = e.clientY
      timer = window.setTimeout(() => {
        if (!control.isConnected || control.disabled) return
        preview = control
        hint.textContent = control.title
        ;(control.closest('dialog') ?? document.body).append(hint)
        const r = control.getBoundingClientRect()
        const mid = (r.left + r.right - hint.offsetWidth) * 0.5
        hint.style.left = Math.max(6, Math.min(mid, innerWidth - hint.offsetWidth - 6)) + 'px'
        hint.style.top =
          (r.top - hint.offsetHeight > 22 ? r.top - hint.offsetHeight - 14 : r.bottom + 12) + 'px'
      }, 425)
    }
    function move(e: PointerEvent) {
      if (pressed && Math.hypot(e.clientX - x, e.clientY - y) > 10) clear()
    }
    function up() {
      if (!preview) return clear()
      pressed = null
      timer = window.setTimeout(clear, 800)
    }
    function click(e: MouseEvent) {
      if (preview && e.detail > 0 && e.target instanceof Node && preview.contains(e.target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      if (!preview || !e.detail) clear()
    }
    const events = new AbortController()
    const opts = { capture: true, signal: events.signal }
    document.addEventListener('pointerdown', down, opts)
    document.addEventListener('pointermove', move, opts)
    document.addEventListener('pointerup', up, opts)
    document.addEventListener('pointercancel', clear, opts)
    document.addEventListener('click', click, opts)
    document.addEventListener('keydown', clear, opts)
    document.addEventListener('scroll', clear, opts)
    document.addEventListener(
      'contextmenu',
      (e) => {
        if (pressed || preview) e.preventDefault()
      },
      opts,
    )
    return () => {
      events.abort()
      clear()
    }
  }, [])
}
