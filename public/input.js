// PCM and timing only. FFT, pitch and inference stay off the audio thread.
class VocalInput extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.dry = options?.processorOptions?.dry
    this.both = options?.processorOptions?.both
    this.ring = options?.processorOptions?.ring
    this.size = this.ring?.slots[0].pcm.length ?? 1024
    this.next = 0
    this.index = 0
    this.notice = { slot: 0, end: 0 }
    this.prepare()
  }
  prepare() {
    const ring = this.ring
    this.slot = -1
    if (ring && !Atomics.load(ring.busy, this.next)) {
      this.slot = this.next
      this.next = (this.next + 1) % ring.slots.length
      const view = ring.slots[this.slot]
      this.buffer = view.pcm
      this.wet = view.wet
    } else {
      // No shared memory or a slow UI. Transfer an independent packet
      // instead of overwriting a pending packet or dropping the input.
      this.buffer = new Float32Array(this.size)
      this.wet = this.both ? new Float32Array(this.size) : undefined
    }
  }
  process(inputs) {
    const channels = inputs[0]
    if (!channels?.length) return true
    if (this.dry != null && channels.length < 2) {
      this.port.postMessage({ missing: true })
      return false
    }
    const ch = channels[this.dry ?? 0]
    for (let i = 0; i < ch.length; i++) {
      if (this.wet) this.wet[this.index] = channels[1 - this.dry][i]
      this.buffer[this.index++] = ch[i]
      if (this.index !== this.size) continue
      const end = (currentFrame + i + 1) / sampleRate
      if (this.slot >= 0) {
        Atomics.store(this.ring.busy, this.slot, 1)
        this.notice.slot = this.slot
        this.notice.end = end
        this.port.postMessage(this.notice)
      } else {
        const buffers = [this.buffer.buffer]
        if (this.wet) buffers.push(this.wet.buffer)
        this.port.postMessage({ pcm: this.buffer, wet: this.wet, end }, buffers)
      }
      this.index = 0
      this.prepare()
    }
    return true
  }
}
registerProcessor('vocal-input', VocalInput)
