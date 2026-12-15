import { androidApp, AndroidInput } from './android.ts'

// Android WebView microphone capture asks for MODIFY_AUDIO_SETTINGS. Use the
// same native input as rehearsal so the call route stays under device control.
export async function noteStream(video: boolean, device: string, signal: AbortSignal, onEnd: () => void) {
  const stream = new MediaStream()
  let audio: AndroidInput | undefined, ctx: AudioContext | undefined
  let closed = false
  const release = () => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', release)
    audio?.close()
    stream.getTracks().forEach((t) => t.stop())
    if (ctx) void ctx.close().catch(() => {})
  }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', release, { once: true })
    if (!androidApp || video) {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: androidApp ? false : device ? { deviceId: { ideal: device } } : true,
        video: video ? { facingMode: 'user' } : false,
      })
      media.getTracks().forEach((t) => (closed ? t.stop() : stream.addTrack(t)))
      signal.throwIfAborted()
    }
    if (androidApp) {
      const context = (ctx = new AudioContext({ sampleRate: 48000 }))
      const output = context.createMediaStreamDestination()
      stream.addTrack(output.stream.getAudioTracks()[0])
      audio = new AndroidInput()
      await audio.open(
        context,
        device,
        (pcm, end, rate) => {
          if (closed) return
          const node = context.createBufferSource()
          node.buffer = context.createBuffer(1, pcm.length, rate)
          node.buffer.getChannelData(0).set(pcm)
          node.connect(output)
          const when = end - pcm.length / rate + 0.075
          if (when + node.buffer.duration > context.currentTime)
            node.start(Math.max(0, when), Math.max(0, context.currentTime - when))
        },
        onEnd,
      )
      signal.throwIfAborted()
    }
    for (const track of stream.getTracks()) track.addEventListener('ended', onEnd, { once: true })
    return { stream, release }
  } catch (e) {
    release()
    throw e
  }
}
