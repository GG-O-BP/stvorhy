import { locale, term } from '../i18n/index.ts'
import { Channel, invoke } from '@tauri-apps/api/core'
import type { Status } from './io.ts'

type Outcome = 'done' | 'error' | 'save' | ''
type Interrupt = { reason: 'cancel' | 'timeout' | 'unavailable' }
type NotificationState = { enabled: boolean }

// Audio and the job's promise stay in Studio. Only stage names and percentages
// go to the Android service. A new token isolates late taps from a previous job.
export class Processing {
  private readonly token = crypto.randomUUID()
  private last?: { stage: string; percent: number; time: number; cancellable: boolean }
  state: 'starting' | 'active' | 'restricted' | 'finished' = 'starting'
  offerNotifications = false
  constructor(
    private controller: AbortController,
    private changed: () => void,
    private notify: (text: string) => void,
  ) {}

  async begin(stage: string, downloading: boolean) {
    const events = new Channel<Interrupt>()
    events.onmessage = ({ reason }) => {
      if (this.state === 'finished') return
      this.state = 'restricted'
      this.changed()
      if (reason === 'unavailable' || this.last?.cancellable === false) return
      this.controller.abort()
      this.notify(
        reason === 'cancel' ? '작업을 취소했습니다.' : 'Android의 백그라운드 실행 시간이 끝났습니다.',
      )
    }
    try {
      const { enabled } = await invoke<NotificationState>('android_processing', {
        action: 'begin',
        token: this.token,
        events,
        status: { language: locale, stage: term(stage), downloading },
      })
      if (this.state === 'starting') {
        this.state = 'active'
        this.offerNotifications = !enabled
      }
    } catch {
      // A device policy or exhausted background quota must not block a foreground import.
      this.state = 'restricted'
    }
    this.changed()
  }

  async notifications() {
    this.offerNotifications = false
    this.changed()
    const permission = await invoke<NotificationState>('android_processing', {
      action: 'notifications',
      token: this.token,
    }).catch(() => undefined)
    if (!permission?.enabled && this.state === 'active') {
      this.notify('알림 없이도 작업은 계속됩니다. 알림은 Android 앱 설정에서 켤 수 있습니다.')
    }
  }

  update({ stage, progress, downloads }: Status, cancellable: boolean) {
    if (this.state !== 'active' || this.controller.signal.aborted) return
    const fraction = downloads?.length
      ? downloads.reduce((sum, item) => sum + item.percent, 0) / (100 * downloads.length)
      : progress
    const percent = fraction > 0 ? Math.min(100, Math.floor(fraction * 100)) : -1
    const time = performance.now(),
      localized = term(stage)
    if (
      this.last?.stage === localized &&
      this.last.cancellable === cancellable &&
      (percent === this.last.percent || (percent < 100 && time - this.last.time < 700))
    )
      return
    this.last = { stage: localized, percent, cancellable, time }
    void invoke('android_processing', {
      action: 'update',
      token: this.token,
      status: {
        language: locale,
        stage: term(stage),
        percent,
        cancellable,
        downloading: !!downloads?.length,
      },
    }).catch(() => {
      if (this.state === 'active') {
        this.state = 'restricted'
        this.changed()
      }
    })
  }

  async finish(result: Outcome) {
    if (this.state === 'finished') return
    this.state = 'finished'
    this.changed()
    await invoke('android_processing', {
      action: 'finish',
      token: this.token,
      status: { result: document.hidden ? result : '' },
    }).catch(console.warn)
  }
}

// A system save dialog can only be opened once the user is back in the app.
export function waitUntilVisible(signal: AbortSignal) {
  signal.throwIfAborted()
  if (!document.hidden) return
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      document.removeEventListener('visibilitychange', visible)
      signal.removeEventListener('abort', cancel)
    }
    function visible() {
      if (document.hidden) return
      cleanup()
      resolve()
    }
    function cancel() {
      cleanup()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    document.addEventListener('visibilitychange', visible)
  })
}
