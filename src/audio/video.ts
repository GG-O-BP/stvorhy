import { ALL_FORMATS, HLS_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny'
import { SR } from './core.ts'

// A BlobSource reads only the requested ranges. Video frames are never decoded.
export async function readVideo(file: File, signal?: AbortSignal) {
  const input = new Input({
    formats: ALL_FORMATS.filter((f) => !HLS_FORMATS.includes(f)),
    source: new BlobSource(file),
  })
  const cancel = () => input.dispose()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    signal?.throwIfAborted()
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw Error('오디오 트랙을 읽을 수 없습니다.')
    const duration = await track.computeDuration()
    const start = await track.getFirstTimestamp()
    const rate = await track.getSampleRate()
    const size = Math.ceil((duration - start) * rate)
    if (!Number.isSafeInteger(size) || size <= 0 || size > 0x3fffffff)
      throw Error('영상 길이를 확인해 주세요.')
    const channels = Math.min(2, await track.getNumberOfChannels())
    const pcm = new AudioBuffer({ sampleRate: rate, length: size, numberOfChannels: channels })
    const planes = Array.from({ length: channels }, (_, i) => pcm.getChannelData(i))
    let filled = false
    for await (const frame of new AudioSampleSink(track).samples()) {
      try {
        signal?.throwIfAborted()
        if (frame.sampleRate !== rate || frame.numberOfChannels < channels) throw Error('가변 샘플레이트')
        const pos = Math.round((frame.timestamp - start) * rate)
        const first = Math.max(0, -pos),
          last = Math.min(frame.numberOfFrames, size - pos)
        if (last <= first) continue
        for (let c = 0; c < channels; c++)
          frame.copyTo(planes[c].subarray(pos + first, pos + last), {
            format: 'f32-planar',
            planeIndex: c,
            frameOffset: first,
            frameCount: last - first,
          })
        filled = true
      } finally {
        frame.close()
      }
    }
    if (!filled) throw Error('빈 오디오 트랙')
    if (rate === SR) return pcm
    const ctx = new OfflineAudioContext(channels, Math.round((size * SR) / rate), SR)
    const audio = ctx.createBufferSource()
    audio.buffer = pcm
    audio.connect(ctx.destination)
    audio.start()
    return await ctx.startRendering()
  } finally {
    signal?.removeEventListener('abort', cancel)
    input.dispose()
  }
}
