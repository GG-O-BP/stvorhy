// The lossy WebP payload is a single VP8 key frame. Canvas may also
// return a PNG when WebP export is unavailable, or a lossless VP8L chunk.
// https://developers.google.com/speed/webp/docs/riff_container
export function vp8Frame(bytes: Uint8Array, width: number, height: number) {
  const u = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (u.byteLength < 20 || u.getUint32(0) !== 0x52494646 || u.getUint32(8) !== 0x57454250) return
  const end = 8 + u.getUint32(4, true)
  if (end > u.byteLength) return
  for (let offset = 12; offset + 8 <= end;) {
    const size = u.getUint32(offset + 4, true),
      data = offset + 8
    if (data + size > end) return
    if (u.getUint32(offset) === 0x56503820) {
      if (
        size < 10 ||
        bytes[data] & 1 ||
        bytes[data + 3] !== 0x9d ||
        bytes[data + 4] !== 1 ||
        bytes[data + 5] !== 0x2a ||
        (u.getUint16(data + 6, true) & 0x3fff) !== width ||
        (u.getUint16(data + 8, true) & 0x3fff) !== height
      )
        return
      return bytes.subarray(data, data + size)
    }
    offset = data + size + (size % 2)
  }
}

export async function keyFrame(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84))
  if (blob?.type === 'image/webp')
    return vp8Frame(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height)
}
