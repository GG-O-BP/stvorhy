// MRT3 consumes 40 ms of stereo at 48 kHz per tick. The local helper expands
// our mono microphone channel. Keep positions in source samples across packets.
export const mrtFrames = 1920
export const mrtRate = 48000
const blockSeconds = mrtFrames / mrtRate
export const mrtLead = 5 * blockSeconds

export class MrtInput {
  private origin?: number
  private sample = 0
  private previous = 0
  private block = new DataView(new ArrayBuffer(2 * mrtFrames))

  push(pcm: Float32Array, end: number, rate: number, send: (pcm: ArrayBuffer, at: number) => void) {
    const start = end - pcm.length / rate
    this.origin ??= start
    const from = (start - this.origin) * mrtRate
    const to = Math.ceil((end - this.origin) * mrtRate - 1e-7)
    // Never iterate over a suspended tab's entire clock jump.
    if (from - this.sample > mrtLead * mrtRate) throw Error('MRT3 capture gap')
    for (; this.sample < to; ++this.sample) {
      // One sample of interpolation delay avoids reading into the next packet.
      const position = ((this.sample - from) * rate) / mrtRate - 1
      const j = Math.floor(position + 1e-7)
      const a = j === -1 ? this.previous : (pcm[j] ?? 0)
      const b = pcm[j + 1] ?? a
      const value = a + (b - a) * (position - j)
      const index = this.sample % mrtFrames
      this.block.setInt16(index * 2, Math.max(-32768, Math.min(32767, Math.round(value * 32768))), true)
      if (index === mrtFrames - 1) {
        send(this.block.buffer, this.origin + (this.sample + 1 - mrtFrames) / mrtRate)
        this.block = new DataView(new ArrayBuffer(2 * mrtFrames))
      }
    }
    this.previous = pcm[pcm.length - 1]
  }
}

export function decodeMrt(packet: ArrayBuffer, buffer: AudioBuffer) {
  if (packet.byteLength !== mrtFrames * 4) throw Error('Invalid MRT3 block')
  const data = new DataView(packet)
  for (let c = 0; c < 2; c++) {
    const out = buffer.getChannelData(c)
    for (let i = 0; i < mrtFrames; ++i) out[i] = data.getInt16(4 * i + 2 * c, true) / 32768
  }
}

export const mrtEndpoint = 'ws://127.0.0.1:1437/stvorhy/mrt3/v1'

// A model inventory query never opens the microphone or loads weights.
export function checkMrt(result: (models: string[]) => void) {
  let socket: WebSocket
  try {
    socket = new WebSocket(mrtEndpoint)
  } catch {
    result([])
    return
  }
  const dispose = () => {
    clearTimeout(timer)
    socket.onclose = socket.onopen = socket.onmessage = socket.onerror = null
    socket.close()
  }
  const unavailable = () => {
    dispose()
    result([])
  }
  const timer = window.setTimeout(unavailable, 3000)
  socket.onopen = () => socket.send('models')
  socket.onerror = socket.onclose = unavailable
  socket.onmessage = ({ data }) => {
    dispose()
    result(typeof data === 'string' && data.startsWith('models ') ? data.split(' ').slice(1) : [])
  }
  return dispose
}
