import { useRef, useState, useLayoutEffect, type ReactNode } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { tr } from '../tools/catalog.ts'
import type { ToolProps } from '../tools/shared.tsx'
import type { PublicSlide } from './classroom.ts'

const css = `
.student-view{margin:0;box-sizing:border-box;position:fixed;inset:0;width:100%;height:100%;max-height:none;max-width:none;overflow:auto;padding:6vmin 5vw;background:#10161a;color:#fff;text-align:center;border:0;font-family:system-ui,sans-serif}
.student-view::backdrop{background:#10161a}
.student-view[open],body.student-view{display:flex;flex-direction:column;align-items:center;justify-content:safe center;gap:4vmin}
.student-view .student-target,.student-view .student-line{display:block;flex:none;max-width:100%;word-break:normal;overflow-wrap:anywhere;white-space:pre-wrap;font-weight:700;letter-spacing:0;line-height:1.35}
.student-view .student-target{color:#75ecd6;font-size:clamp(28px,7.6vmin,90px)}
.student-view .student-line{color:white;font-size:clamp(32px,11vmin,144px)}
.student-view .student-target:empty,.student-view .student-line:empty{display:none}
.student-view .student-keys{display:flex;justify-content:center;gap:10px;flex-wrap:wrap}
dialog.student-view[open] .student-keys button:not([hidden]){width:auto;min-height:44px;min-width:64px;flex:none;max-width:100%;padding:8px 15px;background:none;border:0;border-bottom:1px solid #728180;color:white;font-size:15px}
dialog.student-view[open] .student-keys button:enabled:hover{background:none;color:#96e6d6}
dialog.student-view[open] .student-keys button:disabled{background:none;color:#91a29f;opacity:1}
dialog.student-view[open] .student-keys button:focus-visible{outline:3px solid #75ecd6}
`

// Only two plain-text fields ever cross into the child window. Keep no
// opener, storage, network requests, duplicate app or user-selectable URL.
function connectWindow() {
  if (isTauri()) return
  let child: Window | null = null
  try {
    child = window.open('about:blank', '_blank', 'popup,width=1050,height=660')
    if (!child || child === window || child.closed) return
    const view = child
    view.opener = null
    const doc = view.document
    doc.title = 'Stvorhy'
    doc.documentElement.lang = document.documentElement.lang
    const style = doc.createElement('style')
    style.textContent = css
    doc.head.append(style)
    doc.body.className = 'student-view'
    const target = doc.createElement('strong'),
      line = doc.createElement('p')
    target.className = 'student-target'
    line.className = 'student-line'
    line.lang = 'ja'
    doc.body.setAttribute('aria-live', 'polite')
    doc.body.replaceChildren(target, line)
    return {
      alive: () => {
        try {
          return !view.closed && view.document === doc
        } catch {
          return false
        }
      },
      display: (data?: PublicSlide) => {
        target.textContent = data?.target ?? ''
        line.textContent = data?.line ?? ''
      },
      close: () => {
        target.textContent = line.textContent = ''
        try {
          if (!view.closed && view.document === doc) view.close()
        } catch {
          /* detached */
        }
      },
    }
  } catch {
    if (child && child !== window) child.close()
  }
}
export function useStudentScreen(p: ToolProps, onClear: () => void) {
  const [linked, link] = useState(false),
    [blocked, deny] = useState(false),
    [state, show] = useState<'off' | 'local' | 'second'>('off')
  const [data, put] = useState<PublicSlide>()
  const screen = useRef<ReturnType<typeof connectWindow>>(undefined),
    local = useRef<HTMLDialogElement>(null)
  const last = useRef(onClear),
    cancel = useRef(0)
  last.current = onClear
  const blank = () => {
    last.current()
    clearTimeout(cancel.current)
    cancel.current = 0
    screen.current?.display()
    local.current?.close()
    show('off')
    put(undefined)
  }
  const end = () => {
    blank()
    screen.current?.close()
    screen.current = undefined
    link(false)
  }
  useLayoutEffect(() => {
    blank()
  }, [p.r[0], p.r[1]])
  // The operator must explicitly present again after any detour.
  useLayoutEffect(() => {
    const file = (event: Event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'file') blank()
    }
    const hidden = () => {
      if (document.hidden) blank()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (local.current?.open || cancel.current)) {
        event.preventDefault()
        event.stopPropagation()
        blank()
      } else if ((event.ctrlKey || event.metaKey) && event.code === 'KeyO') blank()
    }
    const watch = window.setInterval(() => {
      if (screen.current && !screen.current.alive()) end()
    }, 650)
    document.addEventListener('click', file, true)
    document.addEventListener('change', file, true)
    document.addEventListener('drop', blank, true)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', end)
    window.addEventListener('beforeprint', blank)
    window.addEventListener('keydown', key, true)
    return () => {
      clearInterval(watch)
      document.removeEventListener('click', file, true)
      document.removeEventListener('change', file, true)
      document.removeEventListener('drop', blank, true)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', end)
      window.removeEventListener('beforeprint', blank)
      window.removeEventListener('keydown', key, true)
      end()
    }
  }, [p.s.prefs.profile, p.s.song, p.id])
  const connect = () => {
    end()
    screen.current = connectWindow()
    link(!!screen.current)
    deny(!screen.current)
  }
  const present = (value: PublicSlide, localOnly = !screen.current) => {
    if (!localOnly && !screen.current?.alive()) {
      end()
      return
    }
    const safe = { line: value.line.slice(0, 300), target: value.target.slice(0, 100) }
    put(safe)
    clearTimeout(cancel.current)
    cancel.current = window.setTimeout(blank, 10 * 60 * 1000)
    show(localOnly ? 'local' : 'second')
    if (localOnly) {
      screen.current?.display()
      if (!local.current?.open) local.current?.showModal()
    } else {
      local.current?.close()
      screen.current?.display(safe)
    }
  }
  const menu = (actions?: ReactNode) => (
    <>
      <div className="tools">
        {!linked && !isTauri() && (
          <button onClick={connect}>
            {tr('학생 창 연결', 'Connect student window', '生徒用ウィンドウを接続')}
          </button>
        )}
        {linked && (
          <small>
            {state === 'second'
              ? tr('학생 창에 표시 중', 'Presenting', '表示中')
              : tr('학생 창 비움', 'Window blank', '画面は空です')}
          </small>
        )}
        {(linked || state !== 'off') && (
          <button onClick={blank}>{tr('화면 비우기', 'Blank screen', '画面を消す')}</button>
        )}
        {linked && <button onClick={end}>{tr('수업 종료', 'End session', '授業終了')}</button>}
      </div>
      {blocked && (
        <small role="status">
          {tr(
            '창을 열 수 없습니다. 한 화면으로 진행하세요.',
            'Window unavailable. Use this screen.',
            'ウィンドウを開けない場合はこの画面で進めます。',
          )}
        </small>
      )}
      <style>{css}</style>
      <dialog
        className="student-view"
        ref={local}
        aria-label={tr('학생 화면', 'Student screen', '生徒画面')}
        onCancel={(e) => {
          e.preventDefault()
          e.stopPropagation()
          blank()
        }}
      >
        <strong className="student-target">{data?.target}</strong>
        <p lang="ja" aria-live="polite" className="student-line">
          {data?.line}
        </p>
        <div className="student-keys">
          {actions}
          <button onClick={blank}>{tr('■ 교사 화면', '■ Teacher', '■ 先生画面')}</button>
        </div>
      </dialog>
    </>
  )
  return { linked, state, blank, end, present, menu }
}
