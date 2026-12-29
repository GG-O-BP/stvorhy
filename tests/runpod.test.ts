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
          assert.deepEqual(body.cmd, ['infer', 'pod', 'analysis'])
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
        return new Response(!started ? 'ready' : scenario === 'inference failure' ? 'error' : 'done:12')
      if (path.startsWith('/input/')) {
        assert.equal(path, '/input/' + uploaded)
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
    const job = runpodFission(key, 'infer', 'analysis', input, pcmSize, controller.signal, () => {})
    if (['success', 'lost response', 'lost chunk', 'delete retry'].includes(scenario))
      assert.deepEqual(await job, results.buffer)
    else await assert.rejects(job, scenario.startsWith('cancel') ? { name: 'AbortError' } : /Runpod/)
    assert.equal(requests, scenario === 'lost response' ? 2 : 1)
    assert.equal(deletes, scenario === 'delete retry' ? 2 : 1)
  })
}
