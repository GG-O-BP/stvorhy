import {
  isCudaVersion,
  podIssueText,
  savePodFailure,
  workerIssue,
  workerPhase,
  type PodFailure,
  type PodIssue,
  type PodPhase,
} from './podFailures.ts'
import { runpodGPUs, type Fission, type RunpodGPU } from './separate.ts'

const pods = 'https://api.runpod.io/v2/pods'
const chunk = 4 * 1024 * 1024
const minute = 60_000
export type PodMeter = {
  label: string
  done?: number
  total?: number
  unit?: 'bytes' | 'windows' | 'steps'
  wait?: { gpu: string; deadline: number }
} & ({ step: 'prepare' | 'upload' | 'download' } | { step: 'analyze'; phase: keyof typeof analyzing })

// Completed setup operations, not a time estimate. Image pull and
// extraction can overlap, so both belong to starting the container.
const preparing = {
  boot: ['GPU 서버 시작', 1],
  image: ['실행 환경 다운로드', 1],
  extract: ['실행 환경 압축 풀기', 1],
  container: ['분석 서버 시작', 1],
  torch: ['PyTorch', 2],
  cuda: ['GPU 연결 확인', 2],
  audio: ['torchaudio 설치', 3],
  packages: ['Stem Fission · Node.js 설치', 4],
  onnx: ['ONNX Runtime 설치', 5],
  analysis: ['분석 코드 전송', 6],
} as const
type BootEvent = PodIssue | PodPhase | 'extract' | 'container'
const analyzing = {
  weights: '분리 모델 다운로드',
  separate: '보컬 분리',
  bgv: '백보컬 분리',
  dereverb: '리버브 분리',
  duet: '듀엣 분리',
  pitch: '피치 검출',
  pitchB: '피치 검출 B',
}

function analysisMeter(state: string) {
  if (!state.startsWith('running:')) return
  const key = workerPhase(state)
  if (!key || !Object.hasOwn(analyzing, key)) return
  const phase = key as keyof typeof analyzing
  const meter = { step: 'analyze', phase, label: analyzing[phase] } as const
  const [, , done, total] = state.split(':').map(Number)
  if (!(total > 0 && done >= 0 && done <= total)) return meter
  const unit = phase === 'weights' ? 'bytes' : 'windows'
  return { ...meter, done, total, unit } as const
}

const network = {
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  redirect: 'error',
  cache: 'no-store',
} as const

class PodError extends Error {
  issue: PodIssue
  constructor(issue: PodIssue) {
    super('Runpod · ' + podIssueText(issue))
    this.issue = issue
  }
}

function issueFor(error: unknown, phase: PodPhase): PodIssue {
  if (error instanceof PodError) return error.issue
  if (error instanceof DOMException && error.name === 'TimeoutError') return { phase, reason: 'timeout' }
  if (error instanceof TypeError) return { phase, reason: 'network' }
  if (error instanceof SyntaxError) return { phase, reason: 'data' }
  return { phase, reason: 'failed' }
}

// A container can exit before Python binds its port. Follow only the startup
// window and discard the log text. Missing log permissions must not delay a job.
async function observeBoot(
  url: string,
  key: string,
  signal: AbortSignal,
  report: (issue: BootEvent, fatal?: boolean) => void,
  onPull: (timestamp: unknown) => void,
  liveOnly: boolean,
) {
  // After an in-place restart the previous container's failure is still
  // in this Pod's history. Only follow new events from then on.
  const response = await fetch(url + (liveOnly ? '/logs?tail=0' : '/logs?tail=40'), {
    ...network,
    headers: { Authorization: 'Bearer ' + key, Accept: 'text/event-stream' },
    signal,
  })
  if (response.status === 401 || response.status === 403) return 'denied'
  if (!response.ok || !response.body) return
  const stream = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let image: 'image' | 'extract' | undefined
  try {
    while (!signal.aborted) {
      const { done, value } = await stream.read()
      if (done) break
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop()!
      // Bound individual events, not the lifetime of the stream. Pull progress
      // alone can exceed 128 KiB before the first container start attempt.
      if (pending.length > 16384) pending = ''
      for (const line of lines) {
        if (line.length > 16384 || !line.startsWith('data:')) continue
        let event
        try {
          event = JSON.parse(line.slice(5))
        } catch {
          continue
        }
        if (typeof event?.line !== 'string') continue
        const text = event.line.trim()
        const system = event.source === 'system'
        if (
          system &&
          /^error starting container:.*(?:MOUNT_ATTR_IDMAP|OCI runtime create failed|runc create failed|failed to create shim task)/i.test(
            text,
          )
        ) {
          report({ phase: 'boot', reason: 'runtime' }, true)
          return
        } else if (system && /^start container for /i.test(text)) {
          report('container')
        } else if (system && / (Downloading|Extracting)(?:$|\s+\[)/.test(text)) {
          onPull(event.ts)
          const step = text.includes(' Extracting') ? 'extract' : 'image'
          if (image !== step) {
            image = step
            report(step)
          }
        } else if (text.startsWith('Stvorhy ')) {
          const status = text.slice(8)
          const failure = workerIssue(status)
          const phase = workerPhase(status)
          if (failure) report(failure, true)
          else if (phase) report(phase)
        } else if (system && /^error starting container:/i.test(text))
          report({ phase: 'boot', reason: 'runtime' })
        else if (/^SyntaxError:|^IndentationError:/i.test(text)) report({ phase: 'boot', reason: 'syntax' })
        else if (/no space left on device/i.test(text)) report({ phase: 'boot', reason: 'disk' })
        else if (/CUDA driver version|unsatisfied condition.*cuda|no NVIDIA driver/i.test(text))
          report({ phase: 'cuda', reason: 'cuda' })
        else if (/out of memory|OOMKilled/i.test(text)) report({ phase: 'boot', reason: 'memory' })
        else if (/failed to pull|pull access denied|manifest unknown|image pull failed/i.test(text))
          report({ phase: 'image', reason: 'failed' })
      }
    }
  } finally {
    await stream.cancel()
  }
}

function transient(status: number) {
  return status === 408 || status === 429 || status >= 500
}

// Keep only a few HTTP requests outstanding, even for the largest allowed song.
// A retry runs inside sendBlock, so it never advances the meter twice.
async function transferChunks(
  size: number,
  sendBlock: (offset: number, length: number) => Promise<void>,
  progress: (done: number) => void,
) {
  let next = 0
  let done = 0
  progress(0)
  async function pump() {
    while (next < size) {
      const offset = next
      next += chunk
      const length = Math.min(chunk, size - offset)
      await sendBlock(offset, length)
      done += length
      progress(done)
    }
  }
  await Promise.all([pump(), pump(), pump(), pump()])
}

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    function cancel() {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

async function createPod(
  apiKey: string,
  token: string,
  script: string,
  digest: string,
  gpu: string,
  cloud: 'SECURE' | 'COMMUNITY',
  signal: AbortSignal,
  model?: Fission['model'],
) {
  const idempotency = crypto.randomUUID()
  const body = JSON.stringify({
    name: 'stvorhy-' + idempotency,
    image: 'pytorch/pytorch:2.11.0-cuda12.8-cudnn9-runtime',
    cloud,
    // The image sets the compatibility floor. Prior failures never filter hosts.
    gpu: { id: gpu, count: 1, minCudaVersion: '12.8' },
    disk: 30,
    ports: ['8000/http'],
    // Keep multiline Python out of the provider's command quoting and size limit.
    entrypoint: [
      'python',
      '-I',
      '-c',
      'import sys,base64,gzip;exec(gzip.decompress(base64.b64decode(sys.argv.pop(1))))',
    ],
    cmd: [script, 'pod', digest],
    env: { STVORHY_TOKEN: token, STVORHY_MODEL: model },
    restarts: { policy: 'NEVER', terminateOnExit: true },
    stopAt: new Date(Date.now() + 65 * minute).toISOString(),
  })
  // Keep a pending create alive long enough to learn which Pod to delete
  // even if the user cancels. Replay a lost response with the same key.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!attempt) signal.throwIfAborted()
    try {
      const response = await fetch(pods, {
        ...network,
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotency,
        },
        signal: AbortSignal.timeout(30_000),
        body,
      })
      if (!response.ok) {
        if ([400, 409, 503].includes(response.status)) {
          const message = await response.text()
          if (
            /no (?:longer any |available )?instances|does not have the resources to deploy|insufficient (?:gpu )?(?:capacity|resources)|out of stock|no (?:available )?(?:gpus?|capacity|machines?) (?:available|found)|NO_CAPACITY/i.test(
              message,
            )
          )
            return undefined
        }
        // The gateway may have lost the response after placing the Pod.
        if (!attempt && [408, 429, 502, 503, 504].includes(response.status)) {
          await pause(1000)
          continue
        }
        throw new PodError({ phase: 'create', reason: 'failed', http: response.status })
      }
      const { id, cudaVersion } = await response.json()
      if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(id))
        throw new PodError({ phase: 'create', reason: 'data' })
      return {
        id,
        hostCuda: isCudaVersion(cudaVersion) ? cudaVersion : undefined,
      }
    } catch (error) {
      if (
        attempt ||
        !(error instanceof TypeError || error instanceof DOMException || error instanceof SyntaxError)
      )
        throw error
    }
  }
  throw Error('Runpod')
}

// Tolerate a brief control-plane outage and a new ID not yet visible to GET.
async function inspectPod(url: string, apiKey: string, signal: AbortSignal, phase: PodPhase) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      const response = await fetch(url, {
        ...network,
        headers: { Authorization: 'Bearer ' + apiKey },
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      })
      if (response.ok) return await response.json()
      if (attempt >= 2 || (!transient(response.status) && response.status !== 404))
        throw new PodError({
          phase,
          reason: response.status === 404 ? 'gone' : 'failed',
          http: response.status,
        })
    } catch (error) {
      signal.throwIfAborted()
      if (attempt >= 2 || error instanceof PodError) throw error
    }
    await pause(500 * (attempt + 1), signal)
  }
}

// The provider can restart this container on the already allocated GPU.
// Only do this during setup, before the worker can receive any inputs.
function recoverable(issue: PodIssue) {
  if (issue.phase === 'boot' || issue.phase === 'image')
    return issue.reason === 'runtime' || issue.reason === 'timeout'
  return (
    issue.phase === 'cuda' &&
    ['uvm', 'incompatible', 'driver', 'device', 'initializing', 'cuda'].includes(issue.reason)
  )
}

async function restartContainer(url: string, apiKey: string, signal: AbortSignal) {
  try {
    const response = await fetch(url + '/action', {
      ...network,
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restart' }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
    return response.ok
  } catch {
    signal.throwIfAborted()
    // An ambiguous reply must never replay this non-idempotent action.
    return false
  }
}

async function terminate(url: string, apiKey: string) {
  // Cleanup has its own deadline, independent of user cancellation and job timeouts.
  for (const delay of [0, 1000, 3000]) {
    if (delay) await pause(delay)
    const result = await fetch(url, {
      ...network,
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: AbortSignal.timeout(10_000),
      keepalive: true,
    }).catch(() => undefined)
    if (result?.ok || result?.status === 404) return
  }
  throw Error('Runpod · Pod 삭제 실패 · ' + url.split('/').pop())
}

// The account key is only used at api.runpod.io. The public proxy accepts
// an independent capability valid for this one process and one input only.
export async function runpodFission(
  apiKey: string,
  script: string,
  program: string,
  input: Blob,
  outputSize: number,
  cancel: AbortSignal,
  progress: (fraction: number, meter: PodMeter) => void,
  gpu: RunpodGPU = 'NVIDIA GeForce RTX 4090',
  cloud: 'SECURE' | 'COMMUNITY' = 'SECURE',
  plan?: Pick<Fission, 'model' | 'bgv' | 'dereverb' | 'unmixx'>,
) {
  // Keep the job fraction monotonic for non-visual consumers. The UI shows
  // the exact counters for each operation, not an estimate of elapsed time.
  const operations = [
    'prepare',
    'upload',
    'weights',
    'separate',
    ...(plan?.bgv ? ['bgv'] : []),
    ...(plan?.dereverb ? ['dereverb'] : []),
    ...(plan?.unmixx ? ['duet', 'pitch', 'pitchB'] : ['pitch']),
    'download',
  ]
  let overall = 0
  let previous: PodMeter | undefined
  function show(meter: PodMeter) {
    if (
      cancel.aborted ||
      (previous?.label === meter.label && previous.done === meter.done && previous.total === meter.total)
    )
      return
    previous = meter
    const operation = meter.step === 'analyze' ? meter.phase : meter.step
    const fraction = meter.total ? (meter.done ?? 0) / meter.total : 0
    overall = Math.max(overall, (operations.indexOf(operation) + fraction) / operations.length)
    progress(overall, meter)
  }
  function prepare(label: string) {
    show({ step: 'prepare', label })
  }
  prepare('Pod 생성')
  const { gzipSync, strToU8 } = await import('fflate')
  const compressed = btoa(String.fromCharCode(...gzipSync(strToU8(script))))
  // Keep the container command small. Upload the compiled analysis worker
  // only to the authenticated Pod, with its SHA-256 pinned at creation.
  const bundle = Uint8Array.from(atob(program), (s) => s.charCodeAt(0))
  const hash = await crypto.subtle.digest('SHA-256', bundle)
  const digest = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
  const token = crypto.randomUUID() + crypto.randomUUID()
  // A capacity refusal creates no Pod. Retry only that definitive refusal.
  // A create in flight (including its idempotent replay) must finish so we
  // can always identify and clean up a Pod even after cancellation.
  let created: Awaited<ReturnType<typeof createPod>>
  try {
    const deadline = Date.now() + 2 * minute
    for (;;) {
      cancel.throwIfAborted()
      if (Date.now() >= deadline) throw new PodError({ phase: 'create', reason: 'capacity' })
      created = await createPod(apiKey, token, compressed, digest, gpu, cloud, cancel, plan?.model)
      if (created) break
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new PodError({ phase: 'create', reason: 'capacity' })
      show({ step: 'prepare', label: 'GPU 배정 대기', wait: { gpu: runpodGPUs[gpu], deadline } })
      await pause(Math.min(5000, remaining), cancel)
    }
  } catch (error) {
    cancel.throwIfAborted()
    const issue = issueFor(error, 'create')
    savePodFailure({ ...issue, time: Date.now(), gpu, cloud, id: '', cleanup: 'none' })
    throw new PodError(issue)
  }
  const { id } = created
  const work = new AbortController()
  const signal = AbortSignal.any([cancel, work.signal, AbortSignal.timeout(60 * minute)])
  const url = pods + '/' + id
  const proxy = 'https://' + id + '-8000.proxy.runpod.net'
  let deletion: Promise<void> | undefined
  const cleanup = () => (deletion ??= terminate(url, apiKey))
  let failure: PodFailure | undefined
  let phase: PodPhase = 'boot'
  let hostCuda = created.hostCuda
  const start = Date.now()
  let restartAllowed = false
  let restarted = false
  let instance: string | null = null
  let retired: string | null = null
  async function waitForWorker(status: (retries: number) => Promise<string>) {
    let evidence: PodIssue | undefined
    const bootOrder = Object.keys(preparing)
    let bootIndex = -1
    let lastProgress = Date.now()
    let lastPull = 0
    const beforeWorker = () => phase === 'image' || phase === 'boot'
    const advanceBoot = (key: PodPhase | 'extract' | 'container') => {
      const index = bootOrder.indexOf(key)
      if (index <= bootIndex) return
      if (index > bootOrder.indexOf('container') && evidence?.reason === 'runtime') evidence = undefined
      lastProgress = Date.now()
      bootIndex = index
      phase = key === 'extract' ? 'image' : key === 'container' ? 'boot' : key
      const [label, done] = preparing[key as keyof typeof preparing]
      show({ step: 'prepare', label, done, total: 7, unit: 'steps' })
    }
    const boot = new AbortController()
    let fatalIssue = false
    let sleeping: AbortController | undefined
    let readingLogs = false
    let nextLogRead = 0
    function watchBoot() {
      if (readingLogs || Date.now() < nextLogRead) return
      readingLogs = true
      // Refresh a half-open SSE connection. On EOF resume from a short tail on
      // the next poll. A key without log access still works via the status API.
      const watch = AbortSignal.any([signal, boot.signal, AbortSignal.timeout(35_000)])
      void observeBoot(
        url,
        apiKey,
        watch,
        (issue, fatal) => {
          if (watch.aborted) return
          if (typeof issue === 'string') {
            advanceBoot(issue)
          } else {
            // A replayed host error predating a live Python worker is stale.
            if (issue.reason === 'runtime' && !beforeWorker()) return
            evidence = issue
            if (fatal) {
              fatalIssue = true
              sleeping?.abort(new PodError(issue))
            }
          }
        },
        (timestamp) => {
          // The same 40 lines may be replayed on each reconnect. Only a new
          // layer update can extend the inactivity deadline.
          if (phase !== 'image' || typeof timestamp !== 'string') return
          const ts = Date.parse(timestamp)
          if (ts > lastPull) {
            lastPull = ts
            lastProgress = Date.now()
          }
        },
        restarted,
      )
        .catch(() => undefined)
        .then((result) => {
          nextLogRead = result === 'denied' ? Infinity : Date.now() + 3000
          readingLogs = false
        })
    }
    try {
      advanceBoot('boot')
      // RUNNING can precede the image's Python service and its HTTPS route.
      while (true) {
        signal.throwIfAborted()
        if (Date.now() - start > 12 * minute) throw new PodError({ phase, reason: 'timeout' })
        watchBoot()
        // Once Python has started, use its authenticated response directly.
        // A busy account API shouldn't interrupt a healthy installation.
        const probeFirst = !beforeWorker()
        let state = probeFirst ? await status(0).catch(() => '') : ''
        if (!state) {
          const pod = await inspectPod(url, apiKey, signal, phase)
          if (isCudaVersion(pod.cudaVersion)) hostCuda = pod.cudaVersion
          restartAllowed =
            pod.status === 'RUNNING' && Array.isArray(pod.actions) && pod.actions.includes('restart')
          if (!['PROVISIONING', 'STARTING', 'RUNNING'].includes(pod.status))
            throw new PodError({ phase, reason: 'exited' })
          if (pod.status === 'RUNNING') {
            if (pod.runtime?.uptime > 0) advanceBoot('container')
            if (!probeFirst) state = await status(0).catch(() => '')
          }
        }
        signal.throwIfAborted()
        if (state) {
          if (state === 'setup') return
          const issue = workerIssue(state)
          if (issue) {
            evidence = issue
            throw new PodError(issue)
          }
          if (state.startsWith('error')) throw new PodError({ phase, reason: 'failed' })
          const install = workerPhase(state)
          if (install) advanceBoot(install)
        }
        if (fatalIssue && evidence) throw new PodError(evidence)
        if (beforeWorker()) {
          const idle = Date.now() - lastProgress
          // A RUNNING Pod can have zero uptime and no process. In particular,
          // repeated start attempts are not evidence of a successful boot.
          const starting = bootIndex === bootOrder.indexOf('container')
          // A running container that never started the worker gets one
          // early recovery. Active image pulls keep their longer allowance.
          const stalled = starting || (phase === 'boot' && restartAllowed)
          if (idle >= (stalled ? 90_000 : 4 * minute)) throw new PodError({ phase, reason: 'timeout' })
          if (idle >= 30_000) prepare('서버 응답 확인')
          else {
            const [label, done] = preparing[bootOrder[bootIndex] as keyof typeof preparing]
            show({ step: 'prepare', label, done, total: 7, unit: 'steps' })
          }
        }
        sleeping = new AbortController()
        await pause(beforeWorker() ? 4000 : 1500, AbortSignal.any([signal, sleeping.signal]))
        sleeping = undefined
      }
    } catch (error) {
      signal.throwIfAborted()
      throw new PodError(evidence ?? issueFor(error, phase))
    } finally {
      boot.abort()
    }
  }
  const onLeave = () => void cleanup().catch(() => {})
  globalThis.addEventListener?.('pagehide', onLeave, { once: true })
  try {
    signal.throwIfAborted()
    const request = async (path: string, body?: Blob, retries = 12, target?: Uint8Array<ArrayBuffer>) => {
      const deadline = Date.now() + (body || target ? 90_000 : 45_000)
      // Replaying a chunk or the start command cannot enqueue another inference.
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted()
        // Time out a stalled download, not a slow but active mobile connection.
        const idle = target && new AbortController()
        let timer: ReturnType<typeof setTimeout> | undefined
        function receiving() {
          if (!idle) return
          clearTimeout(timer)
          timer = setTimeout(
            () => idle.abort(new DOMException('Runpod', 'TimeoutError')),
            attempt ? 30_000 : 12_000,
          )
        }
        receiving()
        try {
          const response = await fetch(proxy + path, {
            ...network,
            method: body ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + token },
            signal: AbortSignal.any([
              signal,
              idle?.signal ?? AbortSignal.timeout(body ? minute : retries ? 30_000 : 5000),
            ]),
            body,
          })
          if (response.ok) {
            if (path === '/status') {
              const current = response.headers.get('X-Stvorhy-Worker')
              if (current && current === retired) {
                await response.body?.cancel()
                return new ArrayBuffer(0)
              }
              instance = current
            }
            if (!target) return await response.arrayBuffer()
            const reader = response.body?.getReader()
            let offset = 0
            while (reader) {
              const { done, value } = await reader.read()
              if (done) break
              if (offset + value.byteLength > target.length) {
                await reader.cancel()
                throw new PodError({ phase, reason: 'data' })
              }
              target.set(value, offset)
              offset += value.byteLength
              receiving()
            }
            if (offset === target.length) return target.buffer
            // Retry just the truncated block. Never expose a partial plane.
            if (attempt >= 2 || Date.now() >= deadline) throw new PodError({ phase, reason: 'data' })
          } else {
            await response.body?.cancel()
            // Newly routed proxies can return a series of 404s even after setup.
            if (
              (!transient(response.status) && response.status !== 404) ||
              attempt >= retries ||
              Date.now() >= deadline
            )
              throw new PodError({ phase, reason: 'failed', http: response.status })
          }
        } catch (error) {
          signal.throwIfAborted()
          if (
            attempt >= retries ||
            Date.now() >= deadline ||
            !(error instanceof TypeError || error instanceof DOMException)
          )
            throw error
        } finally {
          clearTimeout(timer)
        }
        await pause(Math.min(4000, 500 * (attempt + 1)), signal)
      }
    }
    const status = async (retries?: number) =>
      new TextDecoder().decode(await request('/status', undefined, retries))
    try {
      await waitForWorker(status)
    } catch (error) {
      signal.throwIfAborted()
      if (
        !restartAllowed ||
        !(error instanceof PodError) ||
        !recoverable(error.issue) ||
        Date.now() - start >= 12 * minute
      )
        throw error
      prepare('같은 GPU에서 서버 재시작')
      if (!(await restartContainer(url, apiKey, signal))) throw error
      restarted = true
      retired = instance
      // Let the old proxy drain before probing the new worker. All timers
      // (including the 12-minute boot cap) still belong to the original Pod.
      await pause(2000, signal)
      await waitForWorker(status)
    }
    phase = 'analysis'
    show({
      step: 'prepare',
      label: preparing.analysis[0],
      done: preparing.analysis[1],
      total: 7,
      unit: 'steps',
    })
    await request('/analysis', new Blob([bundle]))
    phase = 'input'
    await transferChunks(
      input.size,
      async (offset, length) => {
        await request('/input/' + offset, input.slice(offset, offset + length))
      },
      (done) => show({ step: 'upload', label: '음원 전송', done, total: input.size, unit: 'bytes' }),
    )
    phase = 'separate'
    show({ step: 'analyze', phase: 'weights', label: '분리 모델 준비' })
    await request('/run/' + input.size, new Blob())
    while (true) {
      const state = await status()
      if (state.startsWith('done:')) {
        phase = 'output'
        const size = Number(state.slice(5))
        if (!Number.isSafeInteger(size) || size <= outputSize || size > outputSize + 64 * 1024 * 1024)
          throw new PodError({ phase, reason: 'data' })
        outputSize = size
        break
      }
      if (state !== 'running') {
        const meter = analysisMeter(state)
        if (!meter) throw new PodError(workerIssue(state) ?? { phase, reason: 'failed' })
        phase = meter.phase
        show(meter)
      }
      await pause(1500, signal)
    }
    const output = new Uint8Array(outputSize)
    await transferChunks(
      outputSize,
      async (offset, length) => {
        await request('/output/' + offset, undefined, 12, output.subarray(offset, offset + length))
      },
      (done) => show({ step: 'download', label: '결과 다운로드', done, total: outputSize, unit: 'bytes' }),
    )
    return output.buffer
  } catch (error) {
    cancel.throwIfAborted()
    const issue = issueFor(error, phase)
    failure = { ...issue, time: Date.now(), id, gpu, cloud, hostCuda, cleanup: 'pending' }
    savePodFailure(failure)
    throw new PodError(issue)
  } finally {
    work.abort()
    globalThis.removeEventListener?.('pagehide', onLeave)
    try {
      await cleanup()
    } catch (error) {
      // A second failure must not erase the reason we entered cleanup.
      const cause =
        failure ?? ({ phase: 'delete', reason: 'failed', time: Date.now(), id, gpu, cloud } as const)
      savePodFailure({ ...cause, cleanup: 'unconfirmed' })
      if (failure && error instanceof Error) throw new Error(podIssueText(failure) + ' · ' + error.message)
      throw error
    }
    if (failure) savePodFailure({ ...failure, cleanup: 'deleted' })
    cancel.throwIfAborted()
  }
}
