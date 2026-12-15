import test from 'node:test'
import assert from 'node:assert/strict'
import { observeRegistration } from '../src/offline-status.ts'

function worker(state: ServiceWorkerState) {
  return Object.assign(new EventTarget(), { state }) as ServiceWorker
}
function set(worker: ServiceWorker, state: ServiceWorkerState) {
  Object.assign(worker, { state })
  worker.dispatchEvent(new Event('statechange'))
}
function fixture(active: ServiceWorker | null, waiting: ServiceWorker | null = null) {
  const reg = Object.assign(new EventTarget(), {
    active,
    waiting,
    installing: null,
  }) as ServiceWorkerRegistration
  const service = new EventTarget() as ServiceWorkerContainer
  const ac = new AbortController()
  const events: string[] = []
  observeRegistration(reg, service, (e) => events.push(e), ac.signal)
  return { reg, service, events, ac }
}

test('an update is visible even when registration.waiting lags statechange', () => {
  const { reg, service, events, ac } = fixture(worker('activated'))
  const next = worker('installing')
  Object.assign(reg, { installing: next })
  reg.dispatchEvent(new Event('updatefound'))
  Object.assign(reg, { installing: null })
  set(next, 'installed')
  assert.deepEqual(events, ['ready', 'waiting'])
  Object.assign(reg, { waiting: next })
  service.dispatchEvent(new Event('controllerchange'))
  assert.equal(events.at(-1), 'waiting')
  set(next, 'redundant')
  assert.equal(events.at(-1), 'ready')
  ac.abort()
  const count = events.length
  service.dispatchEvent(new Event('controllerchange'))
  reg.dispatchEvent(new Event('updatefound'))
  assert.equal(events.length, count)
})

test('waiting before observation is tracked, initial installation is not an update', () => {
  const next = worker('installing')
  const first = fixture(null, next)
  const second = fixture(worker('activated'), next)
  set(next, 'installed')
  assert.deepEqual(first.events, [])
  assert.equal(second.events.at(-1), 'waiting')
  for (const f of [first, second]) Object.assign(f.reg, { waiting: null, active: next })
  set(next, 'activated')
  for (const f of [first, second]) {
    assert.equal(f.events.at(-1), 'ready')
    f.ac.abort()
  }
})
