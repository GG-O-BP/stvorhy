import {
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Output,
  StreamTarget,
  WebMOutputFormat,
  type Input,
  type StreamTargetChunk,
} from 'mediabunny'
import { MediaChunks } from '../coach/next/mediaChunks.ts'

// WebKitGTK can stall before loadedmetadata when WebM starts with video
// alone. Copy the compressed picture once at import, preserving timestamps.
export async function webkitPicture(input: Input, file: File, start: number, signal?: AbortSignal) {
  const track = await input.getPrimaryVideoTrack()
  if (!track || (await track.getFirstTimestamp()) >= start) return file
  const codec = await track.getCodec()
  if (codec !== 'vp8' && codec !== 'vp9' && codec !== 'av1') return file
  const decoderConfig = await track.getDecoderConfig()
  if (!decoderConfig) return file
  const chunks = new MediaChunks()
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write({ data, position }) {
        signal?.throwIfAborted()
        chunks.write(position, data)
      },
    }),
    { chunked: true, chunkSize: chunks.block },
  )
  const output = new Output({ target, format: new WebMOutputFormat() })
  const picture = new EncodedVideoPacketSource(codec)
  output.addVideoTrack(picture)
  try {
    await output.start()
    let first = true
    for await (const packet of new EncodedPacketSink(track).packets()) {
      signal?.throwIfAborted()
      await picture.add(packet, first ? { decoderConfig } : undefined)
      first = false
    }
    picture.close()
    await output.finalize()
    return first ? file : new File(chunks.parts, file.name, { type: 'video/webm' })
  } catch (error) {
    await output.cancel()
    throw error
  }
}
