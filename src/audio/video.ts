import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny'
import { SR } from './core.ts'

// A BlobSource reads only the requested ranges. Video frames are never decoded.
export async function readVideo(file: File, signal?: AbortSignal) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  try {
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
    let filled = false
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      signal?.throwIfAborted()
      if (buffer.sampleRate !== rate) throw Error('가변 샘플레이트')
      const pos = Math.round((timestamp - start) * rate)
      if (pos >= size || pos + buffer.length <= 0) continue
      for (let c = 0; c < channels; c++)
        pcm.copyToChannel(buffer.getChannelData(c).subarray(Math.max(0, -pos)), c, Math.max(0, pos))
      filled = true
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
    input.dispose()
  }
}
