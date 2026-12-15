import { observeRegistration } from './offline-status.ts'
import { isTauri } from '@tauri-apps/api/core'
export const canInstall = import.meta.env.PROD && !isTauri() && 'serviceWorker' in navigator
export const offlineSize =
  canInstall && document.querySelector<HTMLMetaElement>('meta[name="offline-mb"]')?.content
export function watchOffline(status: (value: 'ready' | 'waiting') => void) {
  const signal = new AbortController()
  void navigator.serviceWorker
    .getRegistration('/')
    .then((reg) => {
      if (!reg || signal.signal.aborted) return
      observeRegistration(reg, navigator.serviceWorker, status, signal.signal)
    })
    .catch(() => {})
  return () => signal.abort()
}

export async function offline() {
  const current = await navigator.serviceWorker.getRegistration('/')
  if (current?.waiting?.state === 'installed' && current.active) return 'waiting' as const
  const reg = await navigator.serviceWorker.register('/sw.js')
  const worker = reg.installing ?? reg.waiting ?? reg.active
  if (!worker) throw Error('저장 공간과 네트워크 연결을 확인하세요.')
  return new Promise<'ready' | 'waiting'>((resolve, reject) => {
    const update = () => {
      // An update waits for the old tabs to close. Do not evict their audio files mid-session.
      if (worker.state === 'installed' && reg.active) resolve('waiting')
      else if (worker.state === 'activated') resolve('ready')
      else if (worker.state === 'redundant') reject(Error('저장 공간과 네트워크 연결을 확인하세요.'))
      else return
      worker.removeEventListener('statechange', update)
    }
    worker.addEventListener('statechange', update)
    update()
  })
}
if (canInstall && navigator.serviceWorker.controller) void offline().catch(() => {})
