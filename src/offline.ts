import { isTauri } from '@tauri-apps/api/core'
export const canInstall = import.meta.env.PROD && !isTauri() && 'serviceWorker' in navigator
export async function offline() {
  const reg = await navigator.serviceWorker.register('/sw.js')
  if (reg.active) return
  const worker = reg.installing ?? reg.waiting
  if (!worker) throw Error('저장 공간과 네트워크 연결을 확인하세요.')
  await new Promise<void>((resolve, reject) => {
    const update = () => {
      if (worker.state === 'activated') resolve()
      if (worker.state === 'redundant') reject(Error('저장 공간과 네트워크 연결을 확인하세요.'))
    }
    worker.addEventListener('statechange', update)
    update()
  })
}
if (canInstall && navigator.serviceWorker.controller) void offline().catch(() => {})
