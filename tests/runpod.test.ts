import test from 'node:test'
import assert from 'node:assert/strict'
import { runpodFission } from '../src/audio/runpod.ts'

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
    let uploaded = 0
    let started = false
    const results = new Uint8Array(pcmSize + 4)
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      const headers = new Headers(options.headers)
      assert.equal(options.redirect, 'error')
      if (url.startsWith(api)) {
        assert.equal(headers.get('Authorization'), 'Bearer ' + key)
        if (url === api) {
          assert.equal(options.method, 'POST')
          const body = JSON.parse(String(options.body))
          assert.ok(!String(options.body).includes(key))
          assert.equal(body.restarts.terminateOnExit, true)
          assert.deepEqual(body.cmd.slice(0, 2), ['infer', 'pod'])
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
        assert.equal(path, '/input/' + uploaded)
        if (scenario === 'proxy forbidden') {
          missing++
          return new Response(null, { status: 403 })
        }
        if ((scenario === 'proxy 404' && missing < 5) || scenario === 'proxy unavailable') {
          missing++
          return new Response(null, { status: 404 })
        }
        if (scenario === 'lost chunk' && !lost) {
          lost = true
          throw new TypeError('network')
        }
        uploaded += (options.body as Blob).size
        if (scenario === 'cancel upload') controller.abort()
        return new Response()
      }
      if (path === '/run/' + input.size) {
        assert.equal(uploaded, input.size)
        started = true
        return new Response()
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
