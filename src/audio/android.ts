import { pcmDecoder } from './pcm16.ts'
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

export const androidApp = isTauri() && /Android/i.test(navigator.userAgent)
export type InputDevice = Pick<MediaDeviceInfo, 'deviceId' | 'label'>
export async function inputDevices(): Promise<InputDevice[]> {
  if (androidApp) return invoke('android_microphone', { action: 'devices' })
  const devices = await navigator.mediaDevices?.enumerateDevices()
  return devices?.filter((d) => d.kind === 'audioinput' && d.deviceId) ?? []
}

export function watchNativeAudio(changed: () => void) {
  const packets = new Channel<{ changed: true }>()
  packets.onmessage = changed
  return invoke('android_microphone', { action: 'watch', device: '', packets })
}

type Packet = { pcm: string } | { error: string } | { ended: true }
const rate = 48000

export class AndroidInput {
  private packets = new Channel<Packet>()
  private closed = false

  async open(
    ctx: AudioContext,
    device: string,
    capture: (pcm: Float32Array, end: number, rate: number) => void,
    ended: (message?: string) => void,
  ) {
    // Timestamp from sample count, not the arrival time of each IPC packet.
    // Otherwise a delayed callback can leave gaps or overlap adjacent audio.
    let origin: number | undefined
    let frames = 0
    const decode = pcmDecoder()
    this.packets.onmessage = (packet) => {
      if (!('pcm' in packet)) return ended('error' in packet ? packet.error : undefined)
      let pcm: Float32Array
      try {
        pcm = decode(packet.pcm)
      } catch {
        return ended('마이크 입력을 읽지 못했습니다.')
      }
      origin ??= ctx.currentTime - pcm.length / rate
      frames += pcm.length
      capture(pcm, origin + frames / rate, rate)
    }
    await invoke('android_microphone', { action: 'start', device, packets: this.packets })
    if (!this.closed && ctx.state === 'suspended') await ctx.resume()
    if (this.closed) {
      this.close()
      throw Error('마이크 입력을 중단했습니다.')
    }
  }

  close() {
    this.closed = true
    this.packets.onmessage = () => {}
    void invoke('android_microphone', { action: 'stop', token: this.packets.id }).catch(console.warn)
  }
}
