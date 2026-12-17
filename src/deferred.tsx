import { useEffect, useState, type ReactNode } from 'react'
import { ui } from './i18n/index.ts'

// Hover, focus and idle preparation share the request with the first open.
// A dropped connection must not permanently disable the view.
export function deferred<T extends object>(load: () => Promise<T>) {
  let loaded: T | undefined
  let pending: Promise<T> | undefined
  function request() {
    pending ??= load().then(
      (value) => (loaded = value),
      (error) => {
        pending = undefined
        throw error
      },
    )
    return pending
  }
  function prepare() {
    if (!loaded) void request().catch(() => {})
  }
  function Content({ children }: { children: (value: T) => ReactNode }) {
    const [value, setValue] = useState(() => loaded)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
      if (value || failed) return
      let closed = false
      request().then(
        (module) => {
          if (!closed) setValue(() => module)
        },
        () => {
          if (!closed) setFailed(true)
        },
      )
      return () => {
        closed = true
      }
    }, [value, failed])
    if (value) return children(value)
    return failed ? (
      <button onClick={() => setFailed(false)}>{ui('다시 시도')}</button>
    ) : (
      <span role="status">{ui('불러오는 중…')}</span>
    )
  }
  return { Content, prepare }
}
