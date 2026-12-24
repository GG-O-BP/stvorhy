import assert from 'node:assert/strict'
import test from 'node:test'
import { ModelStartup } from '../src/audio/modelStartup.ts'

class Fake extends EventTarget {
  killed = 0
  portClosed = 0
  onmessage: (() => void) | null = assert.fail
  onerror: (() => void) | null = assert.fail
  terminate() {
    this.killed++
  }
  asModel() {
    return {
      worker: this as unknown as Worker,
      port: { close: () => this.portClosed++ } as unknown as MessagePort,
    }
  }
  ready(type = 'message') {
    this.dispatchEvent(new Event(type))
    this.onmessage?.()
  }
}

test('An unfinished on-device model can be adopted on retry before its first sample, then destroyed', () => {
  for (const kind of ['pitch', 'style', 'voice', 'beat', 'nano-light', 'nano-pro'] as const) {
    const pool = new ModelStartup(),
      old = new Fake(),
      next = new Fake()
    const first = pool.open(kind, () => old.asModel())
    pool.release(kind, first)
    assert.equal(old.onmessage, null)
    assert.equal(old.onerror, null)
    assert.equal(old.killed, 0)
    const retry = pool.open(kind, assert.fail)
    assert.equal(retry, first)
    let signalled = false
    retry.onmessage = () => {
      signalled = true
    }
    old.ready()
    assert.ok(signalled)
    assert.equal(old.killed, 0)
    pool.release(kind, retry)
    assert.equal(old.killed, 1)
    assert.equal(old.portClosed, 1)
    assert.notEqual(
      pool.open(kind, () => next.asModel()),
      first,
    )
    next.onmessage = null
    next.ready()
    pool.release(kind, next.asModel().worker)
    assert.equal(next.killed, 1)
  }
})
test('Discarded Android loads close on readiness, failure or timeout without notifying a stale take', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pool = new ModelStartup()
  for (const type of ['message', 'error', 'messageerror', 'timeout']) {
    const idle = new Fake()
    const w = pool.open('style', () => idle.asModel())
    pool.release('style', w)
    pool.release('style', w)
    if (type === 'timeout') t.mock.timers.tick(30001)
    else idle.ready(type)
    assert.equal(idle.killed, 1)
    assert.equal(idle.portClosed, 1)
    t.mock.timers.tick(30001)
    assert.equal(idle.killed, 1)
  }
})
test('Interleaved model starts never share a worker during a take and release both resources', () => {
  const pool = new ModelStartup(),
    a = new Fake(),
    b = new Fake()
  const first = pool.open('pitch', () => a.asModel()),
    second = pool.open('pitch', () => b.asModel())
  assert.notEqual(first, second)
  pool.release('pitch', first)
  pool.release('pitch', second)
  b.ready()
  assert.equal(b.killed, 1)
  assert.equal(a.killed, 0)
  a.ready()
  assert.equal(a.killed, 1)
})

test('a timed-out piano load cannot be reused or kill its replacement', () => {
  const pool = new ModelStartup(),
    old = new Fake(),
    fresh = new Fake()
  const w = pool.open('nano-light', () => old.asModel())
  pool.release('nano-light', w, false)
  const retry = pool.open('nano-light', () => fresh.asModel())
  assert.notEqual(w, retry)
  old.ready()
  assert.equal(old.killed, 1)
  assert.equal(fresh.killed, 0)
  pool.release('nano-light', retry)
  fresh.ready()
  assert.equal(fresh.killed, 1)
})
