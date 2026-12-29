import { invoke, isTauri } from '@tauri-apps/api/core'

type Task = 'fission' | 'list' | 'qwen' | 'qwen17' | 'sub' | 'md' | 'kara' | 'stars' | 'tract'
const loopback = () =>
  typeof location !== 'undefined' &&
  location.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(location.hostname)
async function request(name: Task, data: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  if (isTauri()) {
    const job = crypto.randomUUID()
    const headers = (action: string) => ({ 'x-stvorhy-model': action, 'x-stvorhy-job': job })
    const bytes = await data.arrayBuffer()
    signal.throwIfAborted()
    const cancel = () =>
      void invoke('desktop_engine', new ArrayBuffer(0), { headers: headers('cancel') }).catch(() => {})
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await invoke<ArrayBuffer>('desktop_engine', bytes, { headers: headers(name) })
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  if (!loopback()) throw Error('로컬 엔진')
  const response = await fetch('/api/engines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Stvorhy-Model': name },
    body: data,
    redirect: 'error',
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw Error('로컬 분석 오류 · ' + name)
  return response.arrayBuffer()
}

let selected: Promise<Set<Task>> | undefined
async function discover() {
  if (typeof window !== 'undefined' && (loopback() || (isTauri() && !/Android/i.test(navigator.userAgent)))) {
    try {
      const result = await request('list', new Blob([]), AbortSignal.timeout(5000))
      return new Set<Task>(JSON.parse(new TextDecoder().decode(result)))
    } catch {
      /* Desktop packs are optional. */
    }
  }
  return new Set<Task>()
}
export async function desktopModels(signal: AbortSignal) {
  signal.throwIfAborted()
  const models = await (selected ??= discover())
  signal.throwIfAborted()
  return models
}
export async function desktopTract(pcm: Float32Array, signal: AbortSignal) {
  const data = new Blob([pcm as Float32Array<ArrayBuffer>])
  const result = await request('tract', data, signal)
  signal.throwIfAborted()
  const points = new Float32Array(result)
  if (points.length !== 248 || !points.every((v) => Number.isFinite(v) && Math.abs(v) <= 16))
    throw Error('VocalTractLab')
  return points
}
export async function desktopJob<T>(
  task: Task,
  pcm: Float32Array,
  signal: AbortSignal,
  text?: string[] | [number, number, string][],
) {
  const parts: BlobPart[] = [pcm as Float32Array<ArrayBuffer>]
  if (text) parts.unshift(JSON.stringify(text) + '\n')
  const out = await request(task, new Blob(parts), signal)
  signal.throwIfAborted()
  return JSON.parse(new TextDecoder().decode(out)) as T
}
export function desktopFission(data: Blob, signal: AbortSignal) {
  return request('fission', data, signal)
}

export function desktopSeparation() {
  const job = crypto.randomUUID()
  const call = (op: string, body: ArrayBuffer = new ArrayBuffer(0)) =>
    invoke<ArrayBuffer>('separate_vocals', body, { headers: { 'x-stvorhy-model': op, 'x-stvorhy-job': job } })
  let opened: Promise<ArrayBuffer> | undefined
  let closed = false
  return {
    async run(input: Float32Array<ArrayBuffer>) {
      await (opened ??= call('neri'))
      if (closed) throw Error('취소')
      return new Float32Array(await call('run', input.buffer))
    },
    close() {
      closed = true
      return opened?.then(() => call('close')).catch(() => {})
    },
  }
}
