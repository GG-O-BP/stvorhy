// Android supplies at most 20 ms at 48 kHz. Capture consumes the returned
// view synchronously, before the next channel event can reuse this workspace.
export function pcmDecoder() {
  const bytes = new Uint8Array(1920)
  const sample = new DataView(bytes.buffer)
  const result = new Float32Array(960)
  const target = bytes as Uint8Array & {
    setFromBase64?(s: string): { read: number; written: number }
  }
  return (encoded: string) => {
    let size: number
    if (target.setFromBase64) {
      const { read, written } = target.setFromBase64(encoded)
      if (read !== encoded.length) throw RangeError('PCM')
      size = written
    } else {
      const raw = atob(encoded)
      size = raw.length
      if (size > bytes.length) throw RangeError('PCM')
      for (let i = 0; i < size; i++) bytes[i] = raw.charCodeAt(i)
    }
    if (size % 2) throw RangeError('PCM')
    for (let i = 0; i < size / 2; i++) result[i] = sample.getInt16(2 * i, true) / 32768
    return size === bytes.length ? result : result.subarray(0, size / 2)
  }
}
