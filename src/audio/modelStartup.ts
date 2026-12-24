// Terminating a worker mid-read can abort the WebView's local asset stream.
// Only uninitialised workers can be handed to a retry. They have received no
// samples yet. A worker that has seen a take is always destroyed on release.
import type { Nano } from './nanoAssets.ts'

export type LiveModel = 'pitch' | 'style' | 'voice' | 'beat'
type ModelId = LiveModel | Nano
export type ModelWorker = { worker: Worker; port?: MessagePort }

type Slot = ModelWorker & { ready: boolean; idle?: ReturnType<typeof setTimeout> }

export class ModelStartup {
  private pending = new Map<ModelId, Slot>()
  private slots = new WeakMap<Worker, Slot>()

  open(id: ModelId, start: () => ModelWorker) {
    const old = this.pending.get(id)
    if (old) {
      this.pending.delete(id)
      clearTimeout(old.idle)
      old.idle = undefined
      return old.worker
    }
    const slot: Slot = { ...start(), ready: false }
    const w = slot.worker
    this.slots.set(w, slot)
    // All model workers acknowledge their own initialisation or failure
    // before the first inference request (including a piano prompt).
    const ready = () => {
      slot.ready = true
      w.removeEventListener('message', ready)
      w.removeEventListener('error', ready)
      w.removeEventListener('messageerror', ready)
      if (slot.idle != null) this.close(id, slot)
    }
    w.addEventListener('message', ready)
    w.addEventListener('error', ready)
    w.addEventListener('messageerror', ready)
    return w
  }

  release(id: ModelId, worker: Worker, retryable = true) {
    const slot = this.slots.get(worker)
    if (!slot || slot.idle != null) return
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
    if (slot.ready) return this.close(id, slot)
    if (retryable && !this.pending.has(id)) this.pending.set(id, slot)
    // Bound the lifetime of a broken asset read even if it never responds.
    slot.idle = setTimeout(() => this.close(id, slot), 30000)
  }

  private close(id: ModelId, slot: Slot) {
    clearTimeout(slot.idle)
    if (this.pending.get(id) === slot) this.pending.delete(id)
    slot.idle = undefined
    this.slots.delete(slot.worker)
    slot.port?.close()
    slot.worker.terminate()
  }
}

export const androidStartup =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && /Android/i.test(navigator.userAgent)
    ? new ModelStartup()
    : undefined
