import { locale, term } from '../i18n/index.ts'
import { Channel, invoke } from '@tauri-apps/api/core'
import { taskPorts } from './taskWorker.ts'
import type { Status } from './io.ts'

type Outcome = 'done' | 'error' | 'save' | ''
type Interrupt = { reason: 'cancel' | 'timeout' | 'unavailable' }
type NotificationState = { enabled: boolean; workers?: boolean }

// Tokens isolate late messages from earlier jobs. Audio crosses directly
// between web workers and Studio, never through the notification bridge.
export class Processing {
  readonly token = crypto.randomUUID()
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
      if (reason === 'cancel' && this.last?.cancellable === false) return
      if (reason === 'unavailable' && !taskPorts.has(this.controller.signal)) return
      this.controller.abort()
      this.notify(
        reason === 'unavailable'
          ? '백그라운드 실행이 제한되었습니다.'
          : reason === 'cancel'
            ? '작업을 취소했습니다.'
            : 'Android의 백그라운드 실행 시간이 끝났습니다.',
      )
    }
    const { signal } = this.controller
    let connect!: (port?: MessagePort) => void
    const ready = new Promise<MessagePort | undefined>((resolve) => (connect = resolve))
    let port: MessagePort | undefined
    const receive = (event: MessageEvent) => {
      if (port || event.data !== 'stvorhy-' + this.token || !event.ports[0]) return
      port = event.ports[0]
      port.onmessage = ({ data }) => {
        if (data === 'ready') connect(port)
      }
    }
    const cancel = () => connect()
    window.addEventListener('message', receive)
    signal.addEventListener('abort', cancel, { once: true })
    let timer = 0
    try {
      const { enabled, workers } = await invoke<NotificationState>('android_processing', {
        action: 'begin',
        token: this.token,
        events,
        status: { language: locale, stage: term(stage), downloading },
      })
      if (workers && !signal.aborted) {
        timer = window.setTimeout(cancel, 30000)
        const channel = await ready
        if (!channel || this.state !== 'starting') {
          await invoke('android_processing', { action: 'finish', token: this.token })
          this.state = 'restricted'
        } else taskPorts.set(signal, channel)
      }
      if (this.state === 'starting') {
        this.state = 'active'
        this.offerNotifications = !enabled
      }
    } catch {
      // A device policy or exhausted background quota must not block a foreground import.
      this.state = 'restricted'
    } finally {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', cancel)
      if (!taskPorts.has(signal)) port?.close()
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

  update({ stage, progress, downloads, serviceReported }: Status, cancellable: boolean) {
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
    // The Activity may receive old progress after resuming. Never send it
    // back over the authoritative service state or re-enable cancellation.
    if (serviceReported) return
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
    taskPorts.get(this.controller.signal)?.close()
    taskPorts.delete(this.controller.signal)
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
