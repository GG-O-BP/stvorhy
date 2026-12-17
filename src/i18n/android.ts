import { invoke } from '@tauri-apps/api/core'
import { choose, preference, subscribe, systemChanged, type Preference } from './index.ts'

type Settings = { preference?: Preference; system?: string }
let last: Preference | undefined
// Android 13+ exposes its own app language picker. Read changes made outside
// the WebView on resume. In-app changes made during a take are sent on stop.
export function syncAndroidLanguage() {
  let serial = 0
  async function sync() {
    if (document.hidden) return
    const id = ++serial
    const requested = last && preference !== last ? preference : undefined
    const result = await invoke<Settings>('android_processing', {
      action: 'language',
      token: '',
      status: { language: requested ?? '' },
    }).catch(() => undefined)
    if (!result || serial !== id) return
    last = result.preference ?? preference
    if (result.preference && preference !== result.preference) {
      await choose(result.preference).catch(() => {})
      if (serial !== id) return
    }
    if (result.system) systemChanged(result.system)
  }
  const stop = subscribe(() => {
    if (last !== preference) void sync()
  })
  void sync()
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('languagechange', sync)
  return () => {
    serial++
    stop()
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('languagechange', sync)
  }
}
