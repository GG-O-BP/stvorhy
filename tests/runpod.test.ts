import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { runpodFission } from '../src/audio/runpod.ts'
import { podIssueText, recentPodFailures, savePodFailure, workerIssue } from '../src/audio/podFailures.ts'

const api = 'https://api.runpod.io/v2/pods'
const proxy = 'https://demo-8000.proxy.runpod.net'
const key = 'test-account-key'
const input = new Blob([new Uint8Array(4 * 1024 * 1024 + 7)])
const pcmSize = 8

for (const scenario of [
  'success',
  'lost response',
  'lost chunk',
  'proxy 404',
  'proxy unavailable',
  'proxy forbidden',
  'provisioning failure',
  'inference failure',
  'cancel create',
  'cancel upload',
  'cancel download',
  'truncated',
  'delete retry',
]) {
  test('Runpod lifecycle · ' + scenario, async (t) => {
    const controller = new AbortController()
    let created = ''
    let token = ''
    let deletes = 0
    let requests = 0
    let lost = false
    let missing = 0
    if (scenario.startsWith('proxy '))
      t.mock.method(globalThis, 'setTimeout', (callback: () => void) => {
        queueMicrotask(callback)
        return 1
      })
    const uploaded = new Set<number>()
    let started = false
    const results = new Uint8Array(pcmSize + 4)
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      const headers = new Headers(options.headers)
      assert.equal(options.redirect, 'error')
      if (url.startsWith(api)) {
        assert.equal(headers.get('Authorization'), 'Bearer ' + key)
        if (url === api + '/demo/logs?tail=40') return new Response(null, { status: 403 })
        if (url === api) {
          assert.equal(options.method, 'POST')
          const body = JSON.parse(String(options.body))
          assert.ok(!String(options.body).includes(key))
          assert.equal(body.restarts.terminateOnExit, true)
          assert.equal(body.cmd[1], 'pod')
          assert.equal(gunzipSync(Buffer.from(body.cmd[0], 'base64')).toString(), 'infer')
          assert.match(body.cmd[2], /^[a-f0-9]{64}$/)
          assert.ok(Date.parse(body.stopAt) > Date.now())
          token = body.env.STVORHY_TOKEN
          const id = headers.get('Idempotency-Key')!
          assert.ok(id)
          if (created) assert.equal(id, created)
          created = id
          if (++requests === 1 && scenario === 'lost response') throw new TypeError('network')
          if (scenario === 'cancel create') controller.abort()
          return Response.json({ id: 'demo' })
        }
        assert.equal(url, api + '/demo')
        if (options.method === 'DELETE') {
          assert.equal(options.signal?.aborted, false)
          deletes++
          if (scenario === 'delete retry' && deletes === 1) return new Response(null, { status: 503 })
          return new Response(null, { status: 204 })
        }
        return Response.json({ status: scenario === 'provisioning failure' ? 'ERROR' : 'RUNNING' })
      }
      assert.equal(headers.get('Authorization'), 'Bearer ' + token)
      assert.ok(url.startsWith(proxy) && token && token !== key)
      const path = url.slice(proxy.length)
      if (path === '/status')
        return new Response(!started ? 'setup' : scenario === 'inference failure' ? 'error' : 'done:12')
      if (path === '/analysis') {
        assert.equal(await (options.body as Blob).text(), 'analysis')
        return new Response()
      }
      if (path.startsWith('/input/')) {
        const offset = Number(path.slice('/input/'.length))
        const size = (options.body as Blob).size
        assert.equal(size, Math.min(4 * 1024 * 1024, input.size - offset))
        if (!offset && scenario === 'proxy forbidden') {
          missing++
          return new Response(null, { status: 403 })
        }
        if (!offset && ((scenario === 'proxy 404' && missing < 5) || scenario === 'proxy unavailable')) {
          missing++
          return new Response(null, { status: 404 })
        }
        if (scenario === 'lost chunk' && !lost) {
          lost = true
          throw new TypeError('network')
        }
        assert.ok(!uploaded.has(offset))
        uploaded.add(offset)
        if (scenario === 'cancel upload') controller.abort()
        return new Response()
      }
      if (path === '/run/' + input.size) {
        assert.deepEqual(uploaded, new Set([0, 4 * 1024 * 1024]))
        started = true
        return new Response()
      }
      if (scenario === 'cancel download') {
        controller.abort()
        throw controller.signal.reason
      }
      assert.equal(path, '/output/0')
      assert.equal(deletes, 0)
      return new Response(scenario === 'truncated' ? results.slice(1) : results)
    })
    const job = runpodFission(key, 'infer', btoa('analysis'), input, pcmSize, controller.signal, () => {})
    if (['success', 'lost response', 'lost chunk', 'proxy 404', 'delete retry'].includes(scenario))
      assert.deepEqual(await job, results.buffer)
    else await assert.rejects(job, scenario.startsWith('cancel') ? { name: 'AbortError' } : /Runpod/)
    if (scenario === 'proxy 404') assert.equal(missing, 5)
    if (scenario === 'proxy unavailable') assert.equal(missing, 13)
    if (scenario === 'proxy forbidden') assert.equal(missing, 1)
    assert.equal(requests, scenario === 'lost response' ? 2 : 1)
    assert.equal(deletes, scenario === 'delete retry' ? 2 : 1)
  })
}

for (const scenario of ['stock returns', 'cancel wait', 'account error', 'server error']) {
  test('Runpod GPU placement · ' + scenario, async (t) => {
    const controller = new AbortController()
    const requests = new Set<string>()
    const delays: number[] = []
    let deleted = 0
    t.mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
      delays.push(ms)
      queueMicrotask(() => {
        if (scenario === 'cancel wait') controller.abort()
        else callback()
      })
      return 1
    })
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      if (url === api + '/placed' && options.method === 'DELETE') {
        deleted++
        return new Response(null, { status: 204 })
      }
      assert.equal(url, api)
      assert.equal(options.method, 'POST')
      const gpu = JSON.parse(String(options.body)).gpu
      assert.deepEqual(gpu, { id: 'NVIDIA L40S', count: 1, minCudaVersion: '12.8' })
      const id = new Headers(options.headers).get('Idempotency-Key')!
      assert.ok(id && !requests.has(id))
      requests.add(id)
      if (scenario === 'account error') return Response.json({ detail: 'balance' }, { status: 400 })
      if (scenario === 'server error')
        return Response.json({ detail: 'failed to create pod' }, { status: 500 })
      if (requests.size < 4)
        return Response.json(
          {
            detail:
              requests.size === 1
                ? 'This machine does not have the resources to deploy your pod. Please try a different machine'
                : requests.size === 2
                  ? 'No instances available'
                  : 'There are no longer any instances available with the requested specifications. Please refresh and try again.',
          },
          { status: 400 },
        )
      controller.abort()
      return Response.json({ id: 'placed' })
    })
    const job = runpodFission(
      key,
      'infer',
      btoa('analysis'),
      input,
      pcmSize,
      controller.signal,
      () => {},
      'NVIDIA L40S',
    )
    if (scenario.endsWith('error')) await assert.rejects(job, /Pod 생성.*HTTP/)
    else await assert.rejects(job, { name: 'AbortError' })
    assert.equal(requests.size, scenario === 'stock returns' ? 4 : 1)
    assert.deepEqual(
      delays,
      scenario === 'stock returns' ? [5000, 5000, 5000] : scenario === 'cancel wait' ? [5000] : [],
    )
    assert.equal(deleted, scenario === 'stock returns' ? 1 : 0)
  })
}

test('duet planes download in bounded parallel chunks and delete once after reassembly', async (t) => {
  const size = 4 * 1024 * 1024
  const output = new Uint8Array(3 * size + 25)
  for (let i = 0; i < 4; i++) output.fill(i + 1, i * size, (i + 1) * size)
  let started = false,
    complete = 0,
    deletes = 0
  const progress: number[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === api + '/demo/logs?tail=40') return new Response(null, { status: 403 })
    if (url === api) {
      const body = JSON.parse(String(options.body))
      assert.equal(body.cloud, 'COMMUNITY')
      assert.equal(body.gpu.id, 'NVIDIA GeForce RTX 4090')
      return Response.json({ id: 'demo' })
    }
    if (url === api + '/demo') {
      if (options.method === 'DELETE') {
        deletes++
        assert.equal(complete, 4)
        return new Response(null, { status: 204 })
      }
      return Response.json({ status: 'RUNNING' })
    }
    const path = url.slice(proxy.length)
    if (path === '/status') return new Response(started ? 'done:' + output.length : 'setup')
    if (path.startsWith('/run/')) started = true
    if (path.startsWith('/output/')) {
      const offset = Number(path.slice('/output/'.length))
      if (!offset) await new Promise((r) => setTimeout(r, 25))
      complete++
      return new Response(output.slice(offset, offset + size))
    }
    return new Response()
  })
  const result = await runpodFission(
    key,
    'infer',
    btoa('pod'),
    input,
    3 * size,
    new AbortController().signal,
    (value) => progress.push(value),
    'NVIDIA GeForce RTX 4090',
    'COMMUNITY',
  )
  assert.deepEqual(new Uint8Array(result), output)
  assert.equal(deletes, 1)
  assert.equal(progress.at(-1), 1)
  assert.deepEqual(
    progress,
    progress.slice().sort((a, b) => a - b),
  )
})

for (const mode of ['install', 'early exit', 'image', 'boot log', 'separation', 'delete failed', 'cancel']) {
  test('Runpod failure record · ' + mode, async (t) => {
    savePodFailure()
    const cancel = new AbortController()
    const calls: string[] = []
    const secret = 'private-token-and-track-name'
    let deletes = 0
    let polls = 0
    let logSignal: AbortSignal | null | undefined
    let beforeDelete = ''
    t.mock.method(globalThis, 'setTimeout', (callback: () => void) => {
      queueMicrotask(callback)
      return 1
    })
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      if (url === api) return Response.json({ id: 'demo' })
      if (url === api + '/demo/logs?tail=40') {
        logSignal = options.signal
        if (mode === 'boot log') {
          const data = new TextEncoder().encode('data: {"line":"Stvorhy error:onnxGpu:disk:1:0"}\n\n')
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(data.slice(0, 17))
                controller.enqueue(data.slice(17))
                controller.close()
              },
            }),
          )
        }
        const event =
          'data: ' + JSON.stringify({ source: 'system', line: 'failed to pull ' + secret }) + '\n\n'
        return mode === 'image' ? new Response(event) : new Response(null, { status: 403 })
      }
      if (url === api + '/demo') {
        if (options.method === 'DELETE') {
          deletes++
          beforeDelete = recentPodFailures()[0]?.cleanup
          return new Response(null, { status: mode === 'delete failed' ? 503 : 404 })
        }
        if (mode === 'boot log' && ++polls < 4) return Response.json({ status: 'STARTING' })
        if (mode === 'image' && ++polls === 1) return Response.json({ status: 'STARTING' })
        if (mode === 'image' || mode === 'early exit') return new Response(null, { status: 404 })
        return Response.json({ status: 'RUNNING' })
      }
      const path = url.slice(proxy.length)
      calls.push(path)
      if (path !== '/status') return new Response(null, { status: 204 })
      if (mode === 'cancel') cancel.abort()
      if (mode === 'separation')
        return new Response(['setup', 'running:duet', 'error:duet:vram:0:0'][polls++])
      return new Response(++polls === 1 ? 'install:audio' : 'error:audio:version:1:0')
    })
    const work = runpodFission(key, 'infer', btoa('analysis'), input, pcmSize, cancel.signal, () => {})
    if (mode === 'cancel') await assert.rejects(work, { name: 'AbortError' })
    else await assert.rejects(work, mode === 'delete failed' ? /torchaudio.*Pod 삭제/ : /Runpod/)
    assert.equal(deletes, mode === 'delete failed' ? 3 : 1)
    assert.ok(logSignal?.aborted)
    const items = recentPodFailures()
    if (mode === 'cancel') return assert.deepEqual(items, [])
    assert.equal(beforeDelete, 'pending')
    assert.equal(items.length, 1)
    assert.equal(items[0].cleanup, mode === 'delete failed' ? 'unconfirmed' : 'deleted')
    assert.equal(items[0].id, 'demo')
    assert.ok(!JSON.stringify(items).includes(secret))
    assert.ok(!JSON.stringify(items).includes(key))
    if (mode !== 'separation') assert.ok(calls.every((p) => p === '/status'))
    if (mode === 'early exit') assert.equal(items[0].http, 404)
    else if (mode === 'boot log') {
      assert.equal(items[0].phase, 'onnxGpu')
      assert.equal(items[0].reason, 'disk')
      assert.equal(calls.length, 0)
    } else if (mode === 'image') assert.equal(items[0].phase, 'image')
    else if (mode === 'separation') assert.equal(items[0].reason, 'vram')
    else {
      assert.equal(items[0].reason, 'version')
      assert.equal(items[0].exit, 1)
    }
  })
}

const systemLine = (line: string, time = 0) =>
  'data: ' + JSON.stringify({ source: 'system', line, ts: new Date(time).toISOString() }) + '\n\n'
const starting = systemLine('start container for test-image: begin')
const mountError = systemLine(
  'error starting container: Error response from daemon: failed to create shim task: OCI runtime create failed: ' +
    'runc create failed: failed to set MOUNT_ATTR_IDMAP on /dev/null: invalid argument',
)

for (const mode of [
  'long pull',
  'reconnect',
  'frozen pull',
  'repeated start',
  'no log permission',
  'slow pull',
]) {
  test('Runpod container startup · ' + mode, async (t) => {
    savePodFailure()
    t.after(() => savePodFailure())
    let now = Date.now()
    const start = now
    let logs = 0
    let deletes = 0
    let creates = 0
    let started = false
    const labels: string[] = []
    const uploads: string[] = []
    const progress = systemLine('private-layer Extracting', start)
    t.mock.method(Date, 'now', () => now)
    t.mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
      now += ms
      queueMicrotask(callback)
      return 1
    })
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      if (url === api) {
        creates++
        return Response.json({ id: 'demo', cudaVersion: '13.4' })
      }
      if (url === api + '/demo/logs?tail=40') {
        logs++
        if (mode === 'no log permission') return new Response(null, { status: 403 })
        if (mode === 'reconnect' && logs > 1) return new Response(starting + mountError)
        if (mode === 'repeated start') return new Response(progress + starting)
        if (mode === 'slow pull')
          return new Response(systemLine('private-layer Extracting [======>   ]  3.204GB/4.101GB', now))
        if (mode !== 'long pull') return new Response(progress)
        const data = new TextEncoder()
        const pull = data.encode(progress.repeat(2000))
        assert.ok(pull.length > 128 * 1024)
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(pull)
              controller.enqueue(data.encode(starting + mountError.slice(0, 35)))
              controller.enqueue(data.encode(mountError.slice(35)))
              controller.close()
            },
          }),
        )
      }
      if (options.method === 'DELETE') {
        deletes++
        return new Response(null, { status: 204 })
      }
      if (url === api + '/demo') return Response.json({ status: 'RUNNING', runtime: { uptime: 0 } })
      if (url === proxy + '/status') {
        if (mode === 'slow pull' && now - start >= 300_000) return new Response(started ? 'done:12' : 'setup')
        return new Response(null, { status: 502 })
      }
      uploads.push(url)
      if (url.startsWith(proxy + '/run/')) started = true
      return new Response(new Uint8Array(12))
    })
    const job = runpodFission(
      key,
      'infer',
      btoa('analysis'),
      input,
      pcmSize,
      new AbortController().signal,
      (_, m) => labels.push(m.label),
      'NVIDIA GeForce RTX 4090',
      'COMMUNITY',
    )
    if (mode === 'slow pull') {
      assert.equal((await job).byteLength, 12)
      assert.ok(started)
      assert.deepEqual(recentPodFailures(), [])
    } else {
      await assert.rejects(job, /Runpod/)
      assert.deepEqual(uploads, [])
      const [record] = recentPodFailures()
      assert.equal(record.cleanup, 'deleted')
      assert.equal(record.hostCuda, '13.4')
      assert.ok(!JSON.stringify(record).includes('private-layer'))
      if (mode === 'reconnect' || mode === 'long pull') {
        assert.equal(record.reason, 'runtime')
        assert.ok(labels.includes('분석 서버 시작'))
        assert.ok(now - start < 15_000)
        if (mode === 'reconnect') assert.equal(logs, 2)
      } else {
        assert.equal(record.reason, 'timeout')
        assert.ok(labels.includes('서버 응답 확인'))
        assert.ok(now - start <= (mode === 'repeated start' ? 100_000 : 250_000))
        if (mode === 'no log permission') assert.equal(logs, 1)
      }
    }
    assert.equal(creates, 1)
    assert.equal(deletes, 1)
  })
}

test('CUDA retries never upload or replace a billed Pod, and preserve the host version for a manual retry', async (t) => {
  savePodFailure()
  t.after(() => savePodFailure())
  const gpu = 'NVIDIA GeForce RTX 4090'
  const requests: string[] = []
  let creates = 0
  let deletes = 0
  let polls = 0
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => {
    queueMicrotask(callback)
    return 1
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === api) {
      const body = JSON.parse(String(options.body))
      assert.equal(body.cloud, 'COMMUNITY')
      creates++
      assert.deepEqual(body.gpu, { id: gpu, count: 1, minCudaVersion: '12.8' })
      return Response.json({ id: 'demo' })
    }
    if (url === api + '/demo/logs?tail=40') return new Response(null, { status: 403 })
    if (url === api + '/demo') {
      if (options.method === 'DELETE') {
        deletes++
        assert.equal(recentPodFailures()[0].cleanup, 'pending')
        return new Response(null, { status: 204 })
      }
      return Response.json({ status: 'RUNNING', cudaVersion: '13.0' })
    }
    requests.push(url)
    return new Response(++polls % 3 ? 'install:cuda' : 'error:cuda:initializing:0:0:802')
  })
  for (let i = 1; i <= 2; i++) {
    await assert.rejects(
      runpodFission(
        key,
        'infer',
        btoa('analysis'),
        input,
        pcmSize,
        new AbortController().signal,
        () => {},
        gpu,
        'COMMUNITY',
      ),
      /CUDA 802/,
    )
    assert.equal(creates, i)
    assert.equal(deletes, i)
    assert.equal(requests.length, 3 * i)
    assert.ok(requests.every((url) => url === proxy + '/status'))
    const [failure] = recentPodFailures()
    assert.equal(failure.cleanup, 'deleted')
    assert.equal(failure.hostCuda, '13.0')
    assert.equal(failure.cuda, 802)
    assert.match(podIssueText(failure, false), /CUDA 802/)
  }
})

test('placement keeps all compatible hosts after two failures and stops when capacity stays empty', async (t) => {
  savePodFailure()
  t.after(() => savePodFailure())
  const gpu = 'NVIDIA GeForce RTX 4090'
  let now = Date.now()
  const begin = now
  for (const [id, reason, hostCuda] of [
    ['a', 'timeout', '13.2'],
    ['b', 'runtime', '13.4'],
  ] as const) {
    savePodFailure({
      time: now,
      id,
      gpu,
      cloud: 'COMMUNITY',
      phase: 'boot',
      reason,
      hostCuda,
      cleanup: 'deleted',
    })
  }
  const requests = new Set<string>()
  const waits: number[] = []
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
    now += ms
    queueMicrotask(callback)
    return 1
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, api)
    const id = new Headers(options.headers).get('Idempotency-Key')!
    assert.ok(!requests.has(id))
    requests.add(id)
    const body = JSON.parse(String(options.body))
    assert.equal(body.cloud, 'COMMUNITY')
    assert.deepEqual(body.gpu, { id: gpu, count: 1, minCudaVersion: '12.8' })
    now += 200
    return new Response('NO_CAPACITY', { status: 409 })
  })
  await assert.rejects(
    runpodFission(
      key,
      'mock',
      btoa('worker'),
      input,
      pcmSize,
      new AbortController().signal,
      (_, meter) => {
        if (meter.wait) {
          assert.equal(meter.wait.gpu, 'RTX 4090')
          waits.push(meter.wait.deadline)
        }
      },
      gpu,
      'COMMUNITY',
      { model: 'v1-Large', unmixx: true },
    ),
    /2분/,
  )
  assert.equal(now - begin, 120000)
  assert.deepEqual(waits, [begin + 120000])
  assert.equal(requests.size, 24)
  const last = recentPodFailures()[0]
  assert.equal(last.reason, 'capacity')
  assert.equal(last.cleanup, 'none')
  assert.equal(last.id, '')
})

test('failure history keeps five distinct jobs and rejects arbitrary worker messages', () => {
  assert.equal(workerIssue('error:cuda:cuda:0:0')?.reason, 'cuda')
  assert.equal(workerIssue('error:cuda:device:0:0:1000'), undefined)
  assert.equal(workerIssue('error:cuda:cuda:0:0:private'), undefined)
  assert.equal(workerIssue('error:audio:cuda:0:0:999'), undefined)
  savePodFailure()
  assert.equal(workerIssue('error:__proto__:memory:0:0'), undefined)
  assert.equal(workerIssue('error:audio:failed:1:0\nprivate message'), undefined)
  for (let i = 1; i <= 7; i++)
    savePodFailure({
      time: i,
      id: 'pod-' + i,
      phase: 'boot',
      reason: 'network',
      cloud: 'COMMUNITY',
      gpu: 'NVIDIA GeForce RTX 4090',
      cleanup: 'deleted',
    })
  assert.deepEqual(
    recentPodFailures().map((x) => x.time),
    [7, 6, 5, 4, 3],
  )
  savePodFailure()
  assert.deepEqual(recentPodFailures(), [])
})
test('Runpod shows setup immediately and counts actual bytes and completed separation windows', async (t) => {
  savePodFailure()
  const steps: { fraction: number; label: string; done?: number; total?: number; unit?: string }[] = []
  const states = [
    'install:cuda',
    'install:audio',
    'install:onnx',
    'setup',
    'running:weights:262144:3618005671',
    'running:separate:0:122',
    'running:separate:31:122',
    'running:separate:31:122',
    'running:separate:62:122',
    'running:bgv:4:12',
    'running:dereverb:5:8',
    'running:duet:7:11',
    'running:pitch',
    'running:pitchB',
    'done:12',
  ]
  let deletes = 0
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => {
    queueMicrotask(callback)
    return 1
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === api) {
      assert.equal(steps[0].label, 'Pod 생성')
      assert.equal(JSON.parse(String(options.body)).env.STVORHY_MODEL, 'v1-Large')
      return Response.json({ id: 'demo' })
    }
    if (url.endsWith('/logs?tail=40'))
      return new Response(
        ['Downloading', 'Extracting', 'Downloading']
          .map(
            (stage) =>
              'data: ' + JSON.stringify({ source: 'system', line: 'private-layer-name ' + stage }) + '\n\n',
          )
          .join(''),
      )
    if (options.method === 'DELETE') {
      deletes++
      return new Response(null, { status: 204 })
    }
    if (url === api + '/demo') return Response.json({ status: 'RUNNING' })
    if (url === proxy + '/status') return new Response(states.shift() || 'error')
    if (url === proxy + '/output/0') return new Response(new Uint8Array(12))
    return new Response()
  })
  await runpodFission(
    key,
    'mock',
    btoa('test'),
    input,
    pcmSize,
    new AbortController().signal,
    (fraction, meter) => steps.push({ fraction, ...meter }),
    'NVIDIA GeForce RTX 4090',
    'COMMUNITY',
    { model: 'v1-Large', bgv: true, dereverb: true, unmixx: true },
  )
  const labels = steps.map(({ label }) => label)
  for (const label of [
    '실행 환경 다운로드',
    '실행 환경 압축 풀기',
    'GPU 연결 확인',
    '분리 모델 다운로드',
    '백보컬 분리',
    '리버브 분리',
    '듀엣 분리',
    '피치 검출',
    '피치 검출 B',
    '결과 다운로드',
  ])
    assert.ok(labels.includes(label), label)
  assert.equal(steps.find((x) => x.label === 'GPU 연결 확인')?.done, 2)
  assert.equal(steps.find((x) => x.label === '분리 모델 다운로드')?.total, 3618005671)
  assert.deepEqual(
    steps.filter((x) => x.label === '보컬 분리').map((x) => [x.done, x.total]),
    [
      [0, 122],
      [31, 122],
      [62, 122],
    ],
  )
  assert.equal(steps.at(-1)?.fraction, 1)
  assert.ok(steps.every((s, i) => !i || s.fraction >= steps[i - 1].fraction))
  assert.ok(!JSON.stringify(steps).includes('private-layer-name'))
  assert.equal(deletes, 1)
})

for (const scenario of [
  'runtime',
  'stalled',
  'cuda',
  'second failure',
  'cancel restart',
  'no restart permission',
  'delete failed',
  'cancel during delete',
  'bad key',
  'after upload',
  'CUDA after upload',
  'host reset required',
]) {
  test('Recover on the allocated Pod · ' + scenario, async (t) => {
    savePodFailure()
    t.after(() => savePodFailure())
    const controller = new AbortController()
    const gpu = 'NVIDIA GeForce RTX 4090'
    const calls: string[] = []
    const labels: string[] = []
    let now = Date.now()
    const start = now
    let restarted = false
    let restartAt = 0
    let staleReplies = 0
    let started = false
    let deletes = 0
    t.mock.method(Date, 'now', () => now)
    t.mock.method(globalThis, 'setTimeout', (cb: () => void, ms: number) => {
      now += ms
      queueMicrotask(cb)
      return 1
    })
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      const path = new URL(url).pathname
      if (options.method === 'POST') calls.push(path)
      if (url === api) {
        const body = JSON.parse(String(options.body))
        assert.equal(body.cloud, 'COMMUNITY')
        assert.deepEqual(body.gpu, { id: gpu, count: 1, minCudaVersion: '12.8' })
        return Response.json({ id: 'demo', cudaVersion: '13.4' })
      }
      if (path.endsWith('/logs')) {
        assert.equal(new URL(url).searchParams.get('tail'), restarted ? '0' : '40')
        if (scenario === 'runtime' && !restarted) return new Response(starting + mountError)
        return new Response(null, { status: 403 })
      }
      if (url === api + '/demo/action') {
        assert.equal(options.method, 'POST')
        assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer ' + key)
        assert.deepEqual(JSON.parse(String(options.body)), { action: 'restart' })
        assert.equal(restarted, false)
        assert.equal(started, false)
        assert.equal(deletes, 0)
        if (scenario === 'no restart permission') return new Response(null, { status: 403 })
        if (scenario === 'cancel restart') controller.abort()
        restartAt = now
        restarted = true
        return new Response(null, { status: 204 })
      }
      if (url === api + '/demo') {
        if (options.method !== 'DELETE') {
          if (scenario === 'bad key') return new Response(null, { status: 403 })
          return Response.json({
            status: 'RUNNING',
            actions: ['restart', 'stop', 'terminate'],
            runtime: { uptime: 0 },
          })
        }
        deletes++
        if (scenario === 'delete failed') return new Response(null, { status: 503 })
        if (scenario === 'cancel during delete') controller.abort()
        return new Response(null, { status: 204 })
      }
      assert.equal(new URL(url).hostname, 'demo-8000.proxy.runpod.net')
      if (path === '/status') {
        if (!restarted && ['runtime', 'stalled'].includes(scenario))
          return new Response(null, { status: 502 })
        if (scenario === 'host reset required') return new Response('error:cuda:uvmreset:0:0:0')
        if (scenario === 'cuda' && (!restarted || staleReplies++ === 0))
          return new Response('error:cuda:uvm:0:0:999', { headers: { 'X-Stvorhy-Worker': 'old' } })
        if ((!restarted && !scenario.endsWith('after upload')) || scenario === 'second failure')
          return new Response('error:cuda:uvm:0:0:999')
        if (!started) return new Response('setup')
        if (scenario === 'CUDA after upload') return new Response('error:cuda:cuda:0:0:999')
        return new Response(scenario === 'after upload' ? 'error:duet:vram:0:0' : 'done:12')
      }
      if (path.startsWith('/run/')) started = true
      return new Response(path.startsWith('/output/') ? new Uint8Array(12) : null)
    })
    const work = runpodFission(
      key,
      'test',
      btoa('worker'),
      new Blob(['pcm']),
      pcmSize,
      controller.signal,
      (_, meter) => labels.push(meter.label),
      gpu,
      'COMMUNITY',
      { model: 'v1-Large', bgv: true, dereverb: true, unmixx: true },
    )
    const successful = ['runtime', 'cuda', 'stalled'].includes(scenario)
    const afterUpload = scenario.endsWith('after upload')
    const restart = !afterUpload && !['bad key', 'host reset required'].includes(scenario)
    if (successful) {
      assert.equal((await work).byteLength, 12)
      assert.deepEqual(recentPodFailures(), [])
      if (scenario === 'stalled') assert.ok(restartAt - start >= 90_000 && restartAt - start < 100_000)
    } else if (scenario.startsWith('cancel')) await assert.rejects(work, { name: 'AbortError' })
    else await assert.rejects(work, scenario === 'delete failed' ? /Pod 삭제/ : /Runpod/)
    assert.deepEqual(calls, [
      '/v2/pods',
      ...(restart ? ['/v2/pods/demo/action'] : []),
      ...(afterUpload || successful || scenario === 'cancel during delete' || scenario === 'delete failed'
        ? ['/analysis', '/input/0', '/run/3']
        : []),
    ])
    assert.equal(labels.includes('같은 GPU에서 서버 재시작'), restart)
    assert.equal(deletes, scenario === 'delete failed' ? 3 : 1)
  })
}

test('lost create reply, transient Pod reads and a short response recover within the same song', async (t) => {
  savePodFailure()
  const ids = new Set<string>()
  let creates = 0,
    polls = 0,
    downloads = 0,
    starts = 0,
    deletes = 0
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => {
    queueMicrotask(callback)
    return 1
  })
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === api) {
      ids.add(new Headers(options.headers).get('Idempotency-Key')!)
      if (++creates === 1) return new Response(null, { status: 502 })
      return Response.json({ id: 'demo' })
    }
    if (url.endsWith('/logs?tail=40')) return new Response(null, { status: 403 })
    if (options.method === 'DELETE') {
      deletes++
      return new Response(null, { status: 204 })
    }
    if (url === api + '/demo') {
      if (++polls === 1) throw new TypeError('connection reset')
      if (polls === 2) return new Response(null, { status: 429 })
      return Response.json({ status: 'RUNNING' })
    }
    if (url === proxy + '/status') return new Response(starts ? 'done:12' : 'setup')
    if (url.includes('/run/')) starts++
    if (url.endsWith('/output/0')) {
      if (++downloads === 1) return new Response(null, { status: 408 })
      return new Response(new Uint8Array(downloads === 2 ? 11 : 12))
    }
    return new Response(null, { status: 204 })
  })
  const result = await runpodFission(
    key,
    'test',
    btoa('analysis'),
    input,
    8,
    new AbortController().signal,
    () => {},
  )
  assert.equal(result.byteLength, 12)
  assert.deepEqual([creates, ids.size, polls, downloads, starts, deletes], [2, 1, 3, 3, 1, 1])
  assert.deepEqual(recentPodFailures(), [])
})

test('a stalled receive replaces just its own partial bytes and only reports committed blocks', async (t) => {
  const size = 4 * 1024 * 1024
  const short = 17
  const events: number[] = []
  let starts = 0,
    fullRequests = 0,
    tailRequests = 0,
    deletes = 0
  // Advance only the stalled read's inactivity timer and its retry backoff.
  // A new chunk before the timer fires must disarm the previous callback.
  const timers = new Map<number, () => void>()
  let token = 0
  t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => {
    const id = ++token
    if (ms === 500) queueMicrotask(fn)
    else timers.set(id, fn)
    return id
  })
  t.mock.method(globalThis, 'clearTimeout', (id: number) => timers.delete(id))
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === api) return Response.json({ id: 'demo' })
    if (options.method === 'DELETE') {
      deletes++
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/logs?tail=40')) return new Response(null, { status: 403 })
    if (url === api + '/demo') return Response.json({ status: 'RUNNING' })
    if (url === proxy + '/status') return new Response(starts ? 'done:' + (size + short) : 'setup')
    if (url.startsWith(proxy + '/run/')) starts++
    if (url === proxy + '/output/' + size) {
      tailRequests++
      return new Response(new Uint8Array(short).fill(7))
    }
    if (url === proxy + '/output/0') {
      if (++fullRequests === 1)
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new Uint8Array([99, 99]))
              options.signal!.addEventListener('abort', () => c.error(options.signal!.reason), { once: true })
              setImmediate(() => {
                assert.equal(timers.size, 1)
                for (const fire of timers.values()) fire()
              })
            },
          }),
        )
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array([11]))
            c.enqueue(new Uint8Array(size - 1).fill(22))
            c.close()
          },
        }),
      )
    }
    return new Response(null, { status: 204 })
  })
  const out = new Uint8Array(
    await runpodFission(key, 'test', btoa('x'), input, size, new AbortController().signal, (_, meter) => {
      if (meter.step === 'download') events.push(meter.done!)
    }),
  )
  assert.deepEqual([out[0], out[1], out[size - 1], out[size], out.at(-1)], [11, 22, 22, 7, 7])
  assert.deepEqual(events, [0, short, size + short])
  assert.deepEqual([starts, fullRequests, tailRequests, deletes, timers.size], [1, 2, 1, 1, 0])
})
