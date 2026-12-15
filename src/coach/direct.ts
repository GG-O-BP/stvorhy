import { supportsWebM } from './webm.ts'
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { listenToClass, shareClass, type Frame } from './peerAV.ts'

const native =
  typeof window !== 'undefined' &&
  typeof RTCPeerConnection === 'undefined' &&
  isTauri() &&
  /Linux/.test(navigator.userAgent) &&
  !/Android/.test(navigator.userAgent)
export const canPair = native || typeof RTCPeerConnection !== 'undefined'
export const canTeach = !native
  ? canPair
  : typeof AudioEncoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioDecoder !== 'undefined' &&
    supportsWebM

type Hooks = {
  open: () => void
  lost: () => void
  interrupted?: () => void
  data: (data: unknown) => void
  media?: (stream: MediaStream) => void
}
export interface Direct {
  exchange(description?: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit | null>
  readonly open: boolean
  send(message: string | Uint8Array<ArrayBuffer>): boolean
  publish(stream?: MediaStream, preview?: HTMLVideoElement | null): Promise<void>
  close(): void
}
export function connect(hooks: Hooks): Direct {
  return native ? new LinuxPeer(hooks) : new BrowserPeer(hooks)
}

class BrowserPeer implements Direct {
  private pc = new RTCPeerConnection({ iceServers: [] })
  private channel?: RTCDataChannel
  private senders: RTCRtpSender[] = []
  private stream = new MediaStream()
  private hooks: Hooks
  private closed = false
  private label: string
  private cancel?: () => void
  constructor(hooks: Hooks) {
    this.hooks = hooks
    this.label = hooks.media ? 'lesson-v1' : 'stvorhy-keys'
    this.pc.ondatachannel = (e) => this.attach(e.channel)
    this.pc.onconnectionstatechange = () => {
      if (this.closed) return
      if (this.pc.connectionState === 'disconnected' && this.hooks.interrupted) this.hooks.interrupted()
      else if (['failed', 'disconnected', 'closed'].includes(this.pc.connectionState)) this.hooks.lost()
    }
  }
  private attach(ch: RTCDataChannel) {
    if (ch.label !== this.label || this.closed || this.channel) {
      ch.close()
      return
    }
    this.channel = ch
    ch.binaryType = 'arraybuffer'
    ch.onopen = () => {
      if (!this.closed) this.hooks.open()
    }
    ch.onclose = () => {
      if (!this.closed) this.hooks.lost()
    }
    ch.onmessage = (e) => {
      if (this.open) this.hooks.data(e.data)
    }
  }
  get open() {
    return !this.closed && this.channel?.readyState === 'open'
  }
  send(data: string | Uint8Array<ArrayBuffer>) {
    const ch = this.channel
    if (!this.open || !ch || ch.bufferedAmount >= (this.hooks.media ? 65536 : 4096)) return false
    try {
      if (typeof data === 'string') ch.send(data)
      else ch.send(data)
      return true
    } catch {
      this.hooks.lost()
      return false
    }
  }
  async exchange(description?: RTCSessionDescriptionInit) {
    const pc = this.pc
    if (description) {
      if (this.hooks.media && description.type === 'offer') {
        pc.ontrack = (e) => {
          if (this.closed) return
          this.stream.addTrack(e.track)
          this.hooks.media?.(this.stream)
        }
      }
      await pc.setRemoteDescription(description)
      if (description.type === 'answer') return null
    } else {
      if (this.hooks.media)
        this.senders = (['audio', 'video'] as const).map(
          (kind) => pc.addTransceiver(kind, { direction: 'sendonly' }).sender,
        )
      this.attach(pc.createDataChannel(this.label, { ordered: true }))
    }
    await pc.setLocalDescription()
    if (pc.iceGatheringState !== 'complete')
      await new Promise<void>((ok, fail) => {
        const done = () => {
          if (!this.closed && pc.iceGatheringState !== 'complete') return
          clearTimeout(id)
          this.cancel = undefined
          pc.onicegatheringstatechange = null
          if (this.closed) fail(Error('연결을 종료했습니다.'))
          else ok()
        }
        const id = window.setTimeout(() => fail(Error('직접 연결할 주소가 없습니다.')), 10000)
        this.cancel = done
        pc.onicegatheringstatechange = done
        done()
      })
    if (this.closed || !pc.localDescription) throw Error('연결을 종료했습니다.')
    return pc.localDescription.toJSON() as RTCSessionDescriptionInit
  }
  async publish(stream?: MediaStream) {
    const tracks = [stream?.getAudioTracks()[0], stream?.getVideoTracks()[0]]
    await Promise.all(this.senders.map((sender, i) => sender.replaceTrack(tracks[i] ?? null)))
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.cancel?.()
    this.channel?.close()
    this.pc.close()
    this.stream.getTracks().forEach((t) => t.stop())
  }
}

type Data = { kind: 'cue'; data: string } | { kind: 'keys'; data: number[] }
type NativeEvent = Data | Frame | { kind: 'open' | 'closed' | 'refresh' }

class LinuxPeer implements Direct {
  private events = new Channel<NativeEvent>()
  private token = this.events.id
  private hooks: Hooks
  private closed = false
  private receiving?: ReturnType<typeof listenToClass>
  private sending?: Awaited<ReturnType<typeof shareClass>>
  private queue = Promise.resolve()
  private pending = 0
  private pairing?: Promise<string>
  open = false
  constructor(hooks: Hooks) {
    this.hooks = hooks
    this.events.onmessage = (e) => {
      if (this.closed) return
      switch (e.kind) {
        case 'open':
          this.open = true
          hooks.open()
          return
        case 'closed':
          this.failed()
          return
        case 'keys':
          if (this.open) hooks.data(Uint8Array.from(e.data).buffer)
          return
        case 'cue':
          if (this.open) hooks.data(e.data)
          return
        case 'frame':
          this.receiving?.add(e)
          return
        case 'refresh':
          this.sending?.refresh()
      }
    }
  }
  private failed = () => {
    if (!this.closed) {
      this.close()
      this.hooks.lost()
    }
  }
  async exchange(remote?: RTCSessionDescriptionInit) {
    if (remote?.type === 'answer') {
      await invoke('peer_answer', { token: this.token, sdp: remote.sdp })
      return null
    }
    if (this.pairing) throw Error('연결 코드를 확인하세요.')
    if (remote && this.hooks.media) {
      this.receiving = listenToClass(this.hooks.media, this.failed)
    }
    this.pairing = invoke<string>('peer_open', {
      events: this.events,
      class: !!this.hooks.media,
      offer: remote?.sdp ?? null,
    })
    const sdp = await this.pairing
    if (this.closed) throw Error('연결을 종료했습니다.')
    return { type: remote ? 'answer' : 'offer', sdp } as RTCSessionDescriptionInit
  }
  // Serialize control messages even if the platform resolves IPC calls out of
  // order. Never let a slow video encoder delay the next key release.
  send(data: string | Uint8Array<ArrayBuffer>) {
    if (!this.open || this.pending >= 128) return false
    const packet: Data =
      typeof data === 'string' ? { kind: 'cue', data } : { kind: 'keys', data: Array.from(data) }
    this.pending++
    this.queue = this.queue
      .then(async () => {
        if (this.open) await invoke('peer_send', { token: this.token, packet })
        this.pending--
      })
      .catch(this.failed)
    return true
  }
  async publish(stream?: MediaStream, preview?: HTMLVideoElement | null) {
    this.sending?.stop()
    this.sending = undefined
    if (!stream || !this.open) return
    const lease = await shareClass(
      stream,
      (packet) => invoke('peer_send', { token: this.token, packet }),
      this.failed,
      preview,
    )
    if (this.closed) lease.stop()
    else this.sending = lease
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.open = false
    this.events.onmessage = () => {}
    this.sending?.stop()
    this.receiving?.stop()
    if (this.pairing)
      void this.pairing.then(() => invoke('peer_close', { token: this.token })).catch(() => {})
  }
}
