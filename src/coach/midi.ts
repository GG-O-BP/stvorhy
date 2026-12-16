import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

const nativeMidi = typeof window !== 'undefined' && isTauri() && /Linux|Android/.test(navigator.userAgent)
const android = nativeMidi && /Android/.test(navigator.userAgent)
export const hasMidi = nativeMidi || typeof navigator.requestMIDIAccess === 'function'

export type MidiPort = { id: string; number: string | number; name?: string | null }
export type MidiRoute = { port: string; channel: number; reverse: boolean }
export const midiDefault: MidiRoute = { port: '', channel: 0, reverse: false }
type Trigger = (id: string, note: number, velocity: number, when?: number) => void
type Voice = { pedal: boolean; sounding: Set<number>; raised: Set<number> }

// A damper pedal belongs to one port/channel. Two keyboards can hold the same
// pitch concurrently. Lifting a key or unplugging a port must spare the other.
export class MidiKeys {
  private ports = new Map<string, Map<number, Voice>>()
  private route = midiDefault
  private trigger: Trigger
  private pedal?: (held: boolean) => void
  constructor(trigger: Trigger, pedal?: (held: boolean) => void) {
    this.trigger = trigger
    this.pedal = pedal
  }
  private updatePedal() {
    this.pedal?.([...this.ports.values()].some((channels) => [...channels.values()].some((v) => v.pedal)))
  }
  private matches(port: string, channel: number) {
    const r = this.route
    return (!r.port || r.port === port) && (!r.channel || r.channel === channel + 1)
  }
  filter(route: MidiRoute) {
    const switched = route.reverse !== this.route.reverse
    this.route = { ...route }
    for (const [port, voices] of this.ports) {
      for (const [channel, voice] of voices) {
        const id = 'midi-' + port + '-' + channel + '-'
        if (!this.matches(port, channel)) {
          for (const n of voice.sounding) this.trigger(id + n, n, 0)
          voices.delete(channel)
        } else if (switched) {
          voice.pedal = false
          for (const n of voice.raised) {
            voice.sounding.delete(n)
            this.trigger(id + n, n, 0)
          }
          voice.raised.clear()
        }
      }
    }
    this.updatePedal()
  }
  input(port: string, cmd: number, n: number, v: number, when?: number) {
    if (![cmd, n, v].every(Number.isInteger) || n < 0 || v < 0 || n > 127 || v > 127) return
    const kind = cmd & 240,
      channel = cmd & 15
    if (cmd > 255 || cmd < 128 || (kind !== 144 && kind !== 128 && kind !== 176)) return
    if (kind === 176 ? ![64, 120, 121, 123].includes(n) : n < 21 || n > 108) return
    if (!this.matches(port, channel)) return
    const play = (id: string, n: number, v: number) =>
      when == null ? this.trigger(id, n, v) : this.trigger(id, n, v, when)
    const voices = this.ports.get(port) ?? new Map<number, Voice>()
    this.ports.set(port, voices)
    const key = voices.get(channel) ?? {
      pedal: false,
      sounding: new Set<number>(),
      raised: new Set<number>(),
    }
    voices.set(channel, key)
    const id = 'midi-' + port + '-' + channel + '-'
    const release = (note: number) => {
      key.raised.delete(note)
      if (key.sounding.delete(note)) play(id + note, note, 0)
    }
    if (kind === 176) {
      if (n === 64 || n === 121) {
        key.pedal = n === 64 && (this.route.reverse ? v < 64 : v >= 64)
        if (!key.pedal) key.raised.forEach(release)
      } else {
        if (n === 120) key.pedal = false
        if (key.pedal) key.sounding.forEach((note) => key.raised.add(note))
        else key.sounding.forEach(release)
      }
      this.updatePedal()
    } else if (kind === 144 && v) {
      key.raised.delete(n)
      key.sounding.add(n)
      play(id + n, n, v)
    } else if (key.pedal && key.sounding.has(n)) key.raised.add(n)
    else release(n)
  }
  remove(port: string) {
    const voices = this.ports.get(port)
    this.ports.delete(port)
    this.updatePedal()
    voices?.forEach(({ sounding }, channel) =>
      sounding.forEach((n) => this.trigger('midi-' + port + '-' + channel + '-' + n, n, 0)),
    )
  }
  reset() {
    for (const port of this.ports.keys()) this.remove(port)
  }
}

export function attachMidi(keys: MidiKeys, status: (count?: number, ports?: MidiPort[]) => void) {
  let closed = false
  let detach: (() => void) | undefined
  function close() {
    if (closed) return
    closed = true
    detach?.()
    keys.reset()
  }
  function fail() {
    if (closed) return
    close()
    status()
  }
  if (nativeMidi) {
    const events = new Channel<number[]>()
    let ports: string[] = []
    events.onmessage = ([tag, ...args]) => {
      if (closed) return
      const [port, cmd, n, v] = args
      if (tag === 0) {
        const connected = args.map(String)
        for (const id of ports) if (!connected.includes(id)) keys.remove(id)
        ports = connected
        status(
          ports.length,
          ports.map((id) => ({ id, number: id })),
        )
      } else if (tag === 1) keys.input(String(port), cmd, n, v)
      else if (tag === 3) keys.remove(String(port))
      else if (tag === 4) {
        close()
        status(-1)
      } else fail()
    }
    const start = invoke(android ? 'android_keyboard' : 'keyboard_start', { events })
    void start.catch(fail)
    detach = () => {
      events.onmessage = () => {}
      void start
        .then(() => invoke(android ? 'android_keyboard' : 'keyboard_stop', { token: events.id }))
        .catch(() => {})
    }
  } else {
    void navigator
      .requestMIDIAccess({ sysex: false })
      .then((m) => {
        if (closed) return
        const wired = new Map<string, MIDIInput>()
        const release = (input: MIDIInput) => {
          input.onmidimessage = null
          keys.remove(input.id)
          wired.delete(input.id)
          void input.close().catch(() => {})
        }
        const update = () => {
          if (closed) return
          wired.forEach((input, id) => {
            if (m.inputs.get(id) !== input || input.state === 'disconnected') release(input)
          })
          m.inputs.forEach((input) => {
            if (input.state === 'disconnected' || wired.has(input.id)) return
            wired.set(input.id, input)
            input.onmidimessage = ({ data, timeStamp }) => {
              if (closed || !data || data.length !== 3) return
              const now = performance.now()
              keys.input(
                input.id,
                data[0],
                data[1],
                data[2],
                timeStamp > 0 && timeStamp <= now + 1 && now - timeStamp <= 1500 ? timeStamp : now,
              )
            }
          })
          status(
            wired.size,
            Array.from(wired.values(), ({ id, name }, i) => ({
              id,
              number: i + 1,
              name,
            })),
          )
        }
        m.onstatechange = update
        detach = () => {
          m.onstatechange = null
          wired.forEach(release)
        }
        update()
      })
      .catch(fail)
  }
  return close
}
