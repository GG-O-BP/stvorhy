import { useState } from 'react'
import { unlockScreen, locked } from './protect.ts'
import { tr } from './catalog.ts'
import type { Props } from '../fields.tsx'
export function Screen({ s }: Props) {
  const [pass, set] = useState(''),
    [error, warn] = useState(false),
    [busy, wait] = useState(false)
  const label = tr('화면 잠금 해제', 'Unlock screen', '画面ロック解除')
  return (
    <main
      style={{
        display: 'grid',
        placeItems: 'center',
        minHeight: '100dvh',
        background: '#f5f8f6',
        color: '#193931',
      }}
    >
      <form
        style={{ display: 'grid', gap: 16, maxWidth: '90vw' }}
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          try {
            await unlockScreen(pass)
            s.screenLocked = locked()
            s.emit()
          } catch {
            warn(true)
            set('')
          } finally {
            wait(false)
          }
        }}
      >
        <strong>Stvorhy</strong>
        <label>
          {label}
          <input
            type="password"
            style={{ display: 'block', width: '100%', minHeight: 44 }}
            autoFocus
            autoComplete="off"
            value={pass}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy}>
          {label}
        </button>
        {error && (
          <p role="alert">
            {tr('비밀번호를 확인하세요.', 'Check the password.', 'パスワードを確認してください。')}
          </p>
        )}
      </form>
    </main>
  )
}
