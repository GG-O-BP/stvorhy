import { SR, type Track } from './core.ts'
import { audioPorts } from './routes.ts'
type Device = Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'groupId' | 'label'>
type Sink = AudioContext & { sinkId?: string | object; setSinkId?: (id: string) => Promise<void> }
export function privateOutputs(devices: Device[], heardAt = '') {
  const all = devices.filter((d) => d.kind === 'audiooutput')
  const main = all.find((d) => d.deviceId === 'default') ?? all[0]
  const physical = all.filter(
    (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.groupId,
  )
  // Chromium on Linux can return a synthetic 'default' group. In this case a
  // different group is not proof that the second device is a different output.
  const matches = physical.filter((d) => d.groupId === main?.groupId)
  const known = matches.length === 1
  const selectable = physical.filter((d) => !!d.label.trim())
  const identify = !known && !!main?.groupId && new Set(selectable.map((d) => d.groupId)).size > 1
  const room = known ? matches[0] : identify ? selectable.find((d) => d.deviceId === heardAt) : undefined
  const options = room
    ? (known ? physical : selectable).filter(
        (d) => d.deviceId !== room.deviceId && d.groupId !== room.groupId,
      )
    : []
  return { main, options, identify, selectable, room }
}
export function supportsPrivate() {
  return (
    'setSinkId' in AudioContext.prototype &&
    'sinkId' in AudioContext.prototype &&
    !!navigator.mediaDevices?.enumerateDevices &&
    !!navigator.mediaDevices?.addEventListener
  )
}
function tone(ctx: AudioContext, when: number, pitch: number, level: number, duration: number) {
  const source = ctx.createOscillator(),
    gain = ctx.createGain()
  source.frequency.value = pitch
  gain.gain.setValueAtTime(0, when)
  gain.gain.linearRampToValueAtTime(level, when + 0.005)
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)
  source.connect(gain).connect(ctx.destination)
  source.start(when)
  source.stop(when + duration)
  return source
}
export function testAudience(ctx: AudioContext) {
  if ((ctx as Sink).sinkId) throw Error('출력 장치를 다시 확인하세요.')
  return tone(ctx, ctx.currentTime + 0.05, 392, 0.08, 0.32)
}
// No connection to the audience context. The private graph is torn down on
// any device event, even before the new list of devices is available.
export class PrivateCues {
  private ctx?: Sink
  private speakers?: Sink
  private id = ''
  private heardAt = ''
  private armed = false
  private live = new Set<AudioScheduledSourceNode>()
  private changed?: () => void
  private generation = 0
  private poll?: ReturnType<typeof setTimeout>
  private watch?: AbortController
  private get connected() {
    return (
      !!this.id &&
      !!this.heardAt &&
      this.ctx?.sinkId === this.id &&
      this.ctx.state === 'running' &&
      this.speakers?.sinkId === this.heardAt &&
      this.speakers.state === 'running'
    )
  }
  get active() {
    return this.armed && this.connected
  }
  // Only an armed performance uses this clock. The recording and monitor
  // graph stays on its original AudioContext and is never rerouted.
  get stageContext() {
    return this.active ? this.speakers : undefined
  }
  get device() {
    return this.id
  }
  get audience() {
    return this.heardAt
  }
  async test(device: string, changed: () => void, heardAt = '') {
    this.close()
    if (!supportsPrivate() || !device) throw Error('출력을 분리할 수 없습니다.')
    const ctx: Sink = new AudioContext({ latencyHint: 'interactive' })
    const token = this.generation
    this.ctx = ctx
    this.changed = changed
    this.listen(true)
    try {
      // Both sinks must be explicit. On some Linux setups changing only the
      // system default emits no devicechange and leaves group IDs unchanged.
      const speakers: Sink = (this.speakers = new AudioContext({ latencyHint: 'interactive' }))
      const [devices] = await Promise.all([
        navigator.mediaDevices.enumerateDevices(),
        ctx.resume(),
        speakers.resume(),
      ])
      const { options, room, identify } = privateOutputs(devices, heardAt)
      if (
        !room ||
        !options.some((d) => d.deviceId === device) ||
        !ctx.setSinkId ||
        !speakers.setSinkId ||
        token !== this.generation
      )
        throw Error('output')
      if (identify) await this.guardDefault()
      if (token !== this.generation) throw Error('output')
      await Promise.all([ctx.setSinkId(device), speakers.setSinkId(room.deviceId)])
      const current = await navigator.mediaDevices.enumerateDevices()
      if (token !== this.generation || audioPorts(current) !== audioPorts(devices)) throw Error('output')
      this.id = device
      this.heardAt = room.deviceId
      if (!this.connected) throw Error('output')
      this.verify(token, audioPorts(current))
      for (const output of [ctx, speakers]) {
        output.addEventListener('sinkchange', this.route)
        output.addEventListener('statechange', this.route)
        output.addEventListener('error', this.drop)
      }
      this.keep(tone(ctx, ctx.currentTime + 0.05, 784, 0.065, 0.29))
    } catch (e) {
      if (token === this.generation) this.close()
      throw e
    }
  }
  // Generic default group: no private output until the local OS confirms
  // that a route change can be observed. Loss of the connection also stops it.
  private async guardDefault() {
    if (location.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(location.hostname))
      throw Error('output')
    const watch = (this.watch = new AbortController())
    const limit = setTimeout(() => watch.abort(), 2200)
    try {
      const response = await fetch('/api/stage-outputs', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'omit',
        mode: 'same-origin',
        redirect: 'error',
        headers: { 'X-Stvorhy-Stage': 'outputs' },
        signal: watch.signal,
      })
      const reader = response.body?.getReader()
      if (!response.ok || !reader || response.headers.get('content-type') !== 'application/octet-stream')
        throw Error('output')
      const ready = await reader.read()
      if (ready.done || ready.value.length !== 1 || ready.value[0] !== 1 || watch.signal.aborted)
        throw Error('output')
      const end = () => {
        if (this.watch === watch && !watch.signal.aborted) this.drop()
      }
      void reader.read().then(end, end)
    } finally {
      clearTimeout(limit)
    }
  }
  confirm() {
    if (!this.connected) return false
    this.armed = true
    return true
  }
  // A desktop audio server can retire a sink before Chrome emits devicechange.
  // Recheck while the cue graph exists, including while awaiting confirmation.
  // A previous connection must never mute a newer one when a reply arrives late.
  private verify(token: number, initial: string) {
    this.poll = setTimeout(async () => {
      if (token !== this.generation) return
      this.poll = setTimeout(this.drop, 1500)
      try {
        const list = await navigator.mediaDevices.enumerateDevices()
        if (token !== this.generation) return
        clearTimeout(this.poll)
        if (
          !this.connected ||
          initial !== audioPorts(list) ||
          !privateOutputs(list, this.heardAt).options.some((d) => d.deviceId === this.id)
        ) {
          this.drop()
          return
        }
        this.verify(token, initial)
      } catch {
        if (token === this.generation) this.drop()
      }
    }, 320)
  }
  private route = () => {
    if (!this.connected) this.drop()
  }
  private listen(on: boolean) {
    if (on) {
      navigator.mediaDevices.addEventListener('devicechange', this.drop)
      window.addEventListener('studio-audiochange', this.drop)
      window.addEventListener('pagehide', this.drop)
    } else {
      navigator.mediaDevices?.removeEventListener('devicechange', this.drop)
      window.removeEventListener('studio-audiochange', this.drop)
      window.removeEventListener('pagehide', this.drop)
    }
  }
  private drop = () => {
    const cb = this.changed
    this.close()
    cb?.()
  }
  private keep(n: AudioScheduledSourceNode) {
    this.live.add(n)
    n.onended = () => {
      this.live.delete(n)
      n.disconnect()
    }
  }
  mute() {
    for (const n of this.live) {
      n.onended = null
      try {
        n.stop()
      } catch {}
      n.disconnect()
    }
    this.live.clear()
  }
  close() {
    this.generation++
    this.watch?.abort()
    this.watch = undefined
    clearTimeout(this.poll)
    this.poll = undefined
    this.armed = false
    this.changed = undefined
    if (!this.ctx) return
    this.mute()
    this.listen(false)
    this.id = ''
    this.heardAt = ''
    for (const output of [this.ctx, this.speakers]) {
      if (!output) continue
      output.removeEventListener('sinkchange', this.route)
      output.removeEventListener('statechange', this.route)
      output.removeEventListener('error', this.drop)
      void output.close().catch(() => {})
    }
    this.ctx = this.speakers = undefined
  }
  private at(master: AudioContext, when: number) {
    const ctx = this.ctx!
    // Independent hardware clocks. Resample the time offset for every cue.
    return (
      ctx.currentTime +
      Math.max(0, when - master.currentTime + (master.outputLatency || 0) - (ctx.outputLatency || 0))
    )
  }
  click(master: AudioContext, when: number, accent: boolean) {
    if (!this.active || !this.ctx) return
    this.keep(tone(this.ctx, this.at(master, when), accent ? 1040 : 820, 0.1, 0.06))
  }
  word(master: AudioContext, when: number, t: Track, start: number, end: number) {
    const ctx = this.ctx
    if (!this.active || !ctx) return
    const first = Math.max(0, Math.round((start - t.start) * SR))
    const last = Math.min(t.samples.length, Math.round((end - t.start) * SR))
    if (last <= first) return
    const voice = ctx.createBufferSource(),
      gain = ctx.createGain()
    voice.buffer = ctx.createBuffer(1, last - first, SR)
    voice.buffer.getChannelData(0).set(t.samples.subarray(first, last))
    gain.gain.value = 0.56
    voice.connect(gain).connect(ctx.destination)
    voice.start(this.at(master, when + Math.max(0, t.start - start)))
    this.keep(voice)
  }
}
