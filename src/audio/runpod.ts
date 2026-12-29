const pods = 'https://api.runpod.io/v2/pods'
const chunk = 4 * 1024 * 1024
const minute = 60_000
const network = {
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  redirect: 'error',
  cache: 'no-store',
} as const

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
  signal: AbortSignal,
) {
  const idempotency = crypto.randomUUID()
  const body = JSON.stringify({
    name: 'stvorhy-' + idempotency,
    image: 'pytorch/pytorch:2.11.0-cuda12.8-cudnn9-runtime',
    cloud: 'SECURE',
    gpu: { id: gpu, count: 1, minCudaVersion: '12.8' },
    disk: 30,
    ports: ['8000/http'],
    entrypoint: ['python', '-I', '-c'],
    cmd: [script, 'pod', digest],
    env: { STVORHY_TOKEN: token },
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
        throw Error('Runpod · Pod 생성 · ' + gpu + ' · HTTP ' + response.status)
      }
      const { id } = await response.json()
      if (typeof id !== 'string' || !/^[a-z0-9-]+$/i.test(id)) throw Error('Runpod · Pod ID')
      return id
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
  progress: (fraction: number) => void,
  gpu = 'NVIDIA GeForce RTX 4090',
) {
  const token = crypto.randomUUID() + crypto.randomUUID()
  // Keep the container command small. Upload the compiled analysis worker
  // only to the authenticated Pod, with its SHA-256 pinned at creation.
  const bundle = Uint8Array.from(atob(program), (s) => s.charCodeAt(0))
  const hash = await crypto.subtle.digest('SHA-256', bundle)
  const digest = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
  // A definitive capacity refusal creates no Pod. Issue a fresh placement
  // every five seconds, preserving the model and never changing the price tier.
  let id: string | undefined
  while (!id) {
    cancel.throwIfAborted()
    id = await createPod(apiKey, token, script, digest, gpu, cancel)
    if (!id) await pause(5000, cancel)
  }
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(60 * minute)])
  const url = pods + '/' + id
  const proxy = 'https://' + id + '-8000.proxy.runpod.net'
  const cleanup = () => terminate(url, apiKey)
  const onLeave = () => void cleanup().catch(() => {})
  globalThis.addEventListener?.('pagehide', onLeave, { once: true })
  try {
    signal.throwIfAborted()
    const request = async (path: string, body?: Blob, retries = 12) => {
      const deadline = Date.now() + 45_000
      // Replaying a chunk or the start command cannot enqueue another inference.
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted()
        try {
          const response = await fetch(proxy + path, {
            ...network,
            method: body ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + token },
            signal: AbortSignal.any([signal, AbortSignal.timeout(body ? minute : 30_000)]),
            body,
          })
          if (response.ok) return await response.arrayBuffer()
          // Newly routed proxies can return a series of 404s even after setup.
          if (
            (response.status < 500 && response.status !== 404) ||
            attempt >= retries ||
            Date.now() >= deadline
          )
            throw Error('Runpod · ' + path.split('/')[1] + ' · HTTP ' + response.status)
        } catch (error) {
          signal.throwIfAborted()
          if (
            attempt >= retries ||
            Date.now() >= deadline ||
            !(error instanceof TypeError || error instanceof DOMException)
          )
            throw error
        }
        await pause(Math.min(4000, 500 * (attempt + 1)), signal)
      }
    }
    const status = async (retries?: number) =>
      new TextDecoder().decode(await request('/status', undefined, retries))
    // RUNNING can precede the image's Python service and its HTTPS route.
    const start = Date.now()
    while (true) {
      signal.throwIfAborted()
      if (Date.now() - start > 12 * minute) throw Error('Runpod · 시작 시간 초과')
      const response = await fetch(url, {
        ...network,
        headers: { Authorization: 'Bearer ' + apiKey },
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      })
      if (!response.ok) throw Error('Runpod · Pod 상태 · HTTP ' + response.status)
      const pod = await response.json()
      if (pod.status === 'RUNNING' && (await status(0).catch(() => '')) === 'setup') break
      if (!['PROVISIONING', 'STARTING', 'RUNNING'].includes(pod.status)) throw Error('Runpod · 시작 실패')
      await pause(4000, signal)
    }
    await request('/analysis', new Blob([bundle]))
    for (let offset = 0; offset < input.size; offset += chunk) {
      const block = input.slice(offset, offset + chunk)
      await request('/input/' + offset, block)
      progress(0.2 * ((offset + block.size) / input.size))
    }
    await request('/run/' + input.size, new Blob())
    while (true) {
      const state = await status()
      if (state.startsWith('done:')) {
        const size = Number(state.slice(5))
        if (!Number.isSafeInteger(size) || size <= outputSize || size > outputSize + 64 * 1024 * 1024)
          throw Error('Runpod · 분석 크기')
        outputSize = size
        break
      }
      if (state !== 'running') throw Error('Runpod · Stem Fission')
      await pause(3000, signal)
    }
    const output = new Uint8Array(outputSize)
    for (let offset = 0; offset < outputSize; offset += chunk) {
      const block = await request('/output/' + offset)
      if (block.byteLength !== Math.min(chunk, outputSize - offset)) throw Error('Runpod · PCM')
      output.set(new Uint8Array(block), offset)
      progress(0.8 + 0.2 * ((offset + block.byteLength) / outputSize))
    }
    return output.buffer
  } finally {
    globalThis.removeEventListener?.('pagehide', onLeave)
    await cleanup()
  }
}
