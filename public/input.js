// PCM and timing only. FFT, pitch and inference stay off the audio thread.
class VocalInput extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Float32Array(1024)
    this.index = 0
  }
  process(inputs) {
    const ch = inputs[0]?.[0]
    if (ch)
      for (let i = 0; i < ch.length; i++) {
        this.buffer[this.index++] = ch[i]
        if (this.index === 1024) {
          this.port.postMessage({ pcm: this.buffer, end: (currentFrame + i + 1) / sampleRate }, [
            this.buffer.buffer,
          ])
          this.buffer = new Float32Array(1024)
          this.index = 0
        }
      }
    return true
  }
}
registerProcessor('vocal-input', VocalInput)
