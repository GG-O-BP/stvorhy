import test from 'node:test'
import assert from 'node:assert/strict'
import { mockIPC } from '@tauri-apps/api/mocks'
import type { Channel } from '@tauri-apps/api/core'
import { exportFilename, readYoutube, type Download } from '../src/audio/io.ts'

test('Windows export names avoid reserved devices, including names inside archives', () => {
  for (const name of ['AUX.zip', 'nul.mid', 'Con.take-오디오.wav', 'PRN .csv', 'com1.txt', 'LPT².pdf'])
    assert.equal(exportFilename(name), '_' + name)
  for (const name of ['한 소절 🎵.wav', 'AUX-오디오.wav', 'CONCERT.zip', 'COM10.txt'])
    assert.equal(exportFilename(name), name)
  assert.equal(exportFilename('노래: A/B\n1?.wav. '), '노래_ A_B_1_.wav')
})

test('an early cancellation reaches the native download once its channel is registered', async (t) => {
  Object.assign(globalThis, { window: { crypto }, isTauri: true })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'isTauri')
  })
  const controller = new AbortController()
  const cancelled: number[] = []
  let progress: Channel<Download> | undefined
  mockIPC((command, args) => {
    if (command === 'cancel_youtube') {
      cancelled.push((args as { token: number }).token)
      return
    }
    assert.equal(command, 'youtube_audio')
    progress = (args as { progress: Channel<Download> }).progress
    return new Promise(() => {})
  })
  const request = () => readYoutube('a1234567890', controller.signal, () => assert.fail('late progress'))
  const pending = request()
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.ok(progress)
  assert.deepEqual(cancelled, [progress.id])
  progress.onmessage({ stage: '다운로드 준비 중', percent: 0 })
  progress.onmessage({ stage: '영상 확인 중', percent: 0 })
  assert.deepEqual(cancelled, [progress.id, progress.id])
  await assert.rejects(request(), { name: 'AbortError' })
})
