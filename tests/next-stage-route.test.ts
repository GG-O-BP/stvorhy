import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { rerouted, stageWatch } from '../tools/stage-watch.mjs'

test('N110 a changed server, removed output or changed audio card invalidates prior tests', () => {
  for (const event of [
    "'change' on server #4294967295",
    "'remove' on sink #1",
    "'new' on sink #4",
    "'change' on card #9",
  ]) {
    assert.equal(rerouted('Event ' + event), true, event)
  }
  for (const event of [
    "'change' on sink #2",
    "'new' on sink-input #3",
    "'remove' on source-output #4",
    "'new' on client #5",
  ]) {
    assert.equal(rerouted('Event ' + event), false, event)
  }
})
test('N110 the output signal is a local empty POST only and accepts neither labels nor audio', async () => {
  const server = createServer(stageWatch)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const info = server.address()
    assert.ok(info && typeof info === 'object')
    const origin = 'http://127.0.0.1:' + info.port
    const headers = { origin, 'x-stvorhy-stage': 'outputs' }
    const invalid: RequestInit[] = [
      { headers },
      { method: 'POST', headers: { origin } },
      { method: 'POST', headers: { ...headers, origin: 'https://example.invalid' } },
      { method: 'POST', headers, body: 'ear' },
    ]
    for (const init of invalid) {
      const result = await fetch(origin, init)
      assert.equal(result.status, 403)
      assert.equal(await result.text(), '')
      assert.equal(result.headers.get('cache-control'), 'no-store')
    }
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
