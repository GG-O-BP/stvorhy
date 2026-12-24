import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeClass, classDescription, ClassClock } from '../src/coach/classLink.ts'

test('group rehearsal accepts fixed, bounded signals in exactly one direction', () => {
  const msg = [6, 2, 1, 60, 84, 4400]
  assert.deepEqual(decodeClass(JSON.stringify(msg), false), {
    type: 'invite',
    id: 2,
    cue: { drill: 1, root: 60, bpm: 84 },
    tuning: 440,
  })
  for (const s of [
    [1, 2],
    [2, 42],
    [3, 2],
    [4, 3],
  ]) {
    assert.ok(decodeClass(JSON.stringify(s), true))
    assert.equal(decodeClass(JSON.stringify(s), false), undefined)
  }
  for (const s of [msg, [5, 0, 0], [7, 42, 200], [8, 1], [9, 2], [10, 3]]) {
    assert.ok(decodeClass(JSON.stringify(s), false))
    assert.equal(decodeClass(JSON.stringify(s), true), undefined)
  }
  for (const s of [
    '[',
    new Uint8Array(5),
    '{"message":"hi"}',
    ' '.repeat(160) + '[2,2]',
    ...[
      [],
      [9, 3],
      [3, 0],
      [4, 4],
      [1, -5],
      [7, 1, 1.5],
      [5, 5, 1e12],
      [4, 'message'],
      msg.concat(1),
      [6, 1, 8, 60, 60, 4400],
      [6, 1, 1, 35, 60, 4400],
      [6, 1, 1, 60, 221, 4400],
      [6, 1, 1, 60, 40, 3990],
    ].map((x) => JSON.stringify(x)),
  ]) {
    for (const host of [false, true]) assert.equal(decodeClass(s, host), undefined)
  }
})
test('class descriptions require separate media sections with a single one-way direction', () => {
  function code(host: boolean, dir = host ? 'recvonly' : 'sendonly', end = 'application') {
    return (
      '합창1-' +
      btoa(
        JSON.stringify({
          type: host ? 'answer' : 'offer',
          sdp: 'v=0\r\nm=audio 1 a\r\na=' + dir + '\r\nm=video 2 v\r\na=' + dir + '\r\nm=' + end + ' 3 d\r\n',
        }),
      )
    )
  }
  for (const host of [false, true]) {
    assert.equal(classDescription(code(host), host).type, host ? 'answer' : 'offer')
    for (const c of [
      'bad',
      code(!host),
      code(host, 'sendrecv'),
      code(host, 'inactive'),
      code(host, 'recvonly\na=sendonly'),
      code(host, undefined, 'audio'),
    ])
      assert.throws(() => classDescription(c, host))
  }
})
test('clock rejects reversed, stale and delayed exchanges and prefers short round trips', () => {
  const c = new ClassClock()
  c.sample(300, 100, 299)
  c.sample(300, 200, 2100)
  assert.equal(c.best(2200), undefined)
  c.sample(2200, 1810, 2220)
  c.sample(2220, 2050, 2920)
  assert.equal(c.best(3100)?.offset, -400)
  assert.equal(c.best(3100)?.travel, 20)
  assert.equal(c.best(17000), undefined)
})
import { AnonymousTally } from '../src/coach/next/classPoll.ts'
test('N120 bounded questions, opt-in numeric responses and count-only distribution have fixed directions', () => {
  for (const [fields, host] of [
    [[11, 801, 0], false],
    [[12, 801, 92, 3], true],
    [[13, 801, 3, 0, 4, 0], false],
  ] as const) {
    assert.ok(decodeClass(JSON.stringify(fields), host))
    assert.equal(decodeClass(JSON.stringify(fields), !host), undefined)
  }
  for (const fields of [
    [11, 1, 2],
    [12, 1, 0, 2],
    [12, 2, 1, 4],
    [13, 1, 1, 0, 3, 0],
    [13, 2, 1],
    [12, 2, 3, 0, 1234],
    [12, 42, 42, 'message'],
  ])
    for (const side of [true, false]) assert.equal(decodeClass(JSON.stringify(fields), side), undefined)
})
test('N120 repeated tabs distinguished from missing votes, late or re-sent answer never overwrites an earlier one', () => {
  const t = new AnonymousTally(50, [1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(t.respond(49, 1, 333, 1), false)
  for (let i = 1; i < 7; i++) assert.ok(t.respond(50, i, 10 + i, i % 2))
  assert.equal(t.respond(50, 1, 37, 3), false)
  assert.equal(t.respond(50, 7, 11, 2), false)
  assert.deepEqual(t.summary(), { responded: 6, pending: 1, duplicates: 1 })
  assert.deepEqual(t.finish(), [3, 3, 0, 0])
  assert.equal(t.respond(50, 8, 99, 3), false)
  for (const data of [
    [0, 0, 0, 0],
    [0, 0, 0, 0, 1],
    [0, 0, 0, 1, 1],
  ]) {
    const small = new AnonymousTally(2, [1, 2, 3, 4, 5])
    data.forEach((x, i) => small.respond(2, i + 1, 5 + i, x))
    assert.deepEqual(small.finish(), [0, 0, 0, 0])
  }
})
