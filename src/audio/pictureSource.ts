// In WebKitGTK, the Blob reader can return the wrong range to the MP4
// demuxer on a seek or a rate change. DASH pictures already contain MSE
// segments. Feed those bytes in order, keeping the original library Blob.
async function fragmentedType(file: Blob) {
  const header = await file.slice(0, 65536).text()
  if (header.slice(4, 8) !== 'ftyp' || !header.includes('mvex')) return
  const { BlobSource, Input, MP4 } = await import('mediabunny')
  const input = new Input({ formats: [MP4], source: new BlobSource(file) })
  try {
    const mime = await input.getMimeType()
    if (/^video\/mp4; codecs="avc[13]\.[0-9a-f]{6}"$/i.test(mime) && MediaSource.isTypeSupported(mime))
      return mime
  } finally {
    input.dispose()
  }
}

// Use the same source for the import probe and for playback, including
// backgrounds saved by older versions. Loading never blocks the audio clock.
export function attachPicture(
  el: HTMLVideoElement | HTMLImageElement,
  file: Blob,
  fail: () => void,
  onStream?: (streamed: boolean) => void,
) {
  let disposed = false
  let url = ''
  let feed: MediaSource | undefined
  let buffer: SourceBuffer | undefined
  function release() {
    if (feed) feed.onsourceopen = null
    if (buffer) buffer.onupdateend = buffer.onerror = null
    feed = buffer = undefined
    if (url) URL.revokeObjectURL(url)
  }
  function native() {
    if (disposed) return
    release()
    onStream?.(false)
    el.onerror = fail
    url = URL.createObjectURL(file)
    el.src = url
  }
  function stream(mime?: string) {
    if (disposed) return
    if (!mime) return native()
    const source = (feed = new MediaSource())
    onStream?.(true)
    let offset = 0
    const append = async () => {
      if (feed !== source || source.readyState !== 'open') return
      try {
        if (!buffer) {
          source.onsourceopen = null
          buffer = source.addSourceBuffer(mime)
          buffer.onerror = native
          buffer.onupdateend = append
        }
        if (offset === file.size) return source.endOfStream()
        // Bound temporary storage and wait for each append before reading more.
        const bytes = await file.slice(offset, offset + 1024 * 1024).arrayBuffer()
        if (feed !== source || !buffer) return
        offset += bytes.byteLength
        buffer.appendBuffer(bytes)
      } catch {
        if (feed === source) native()
      }
    }
    source.onsourceopen = append
    el.onerror = native
    url = URL.createObjectURL(source)
    el.src = url
  }
  // Keep the entire seek range resident only for bounded, video-only imports.
  if (
    import.meta.env.TAURI_ENV_PLATFORM === 'linux' &&
    el instanceof HTMLVideoElement &&
    typeof MediaSource !== 'undefined' &&
    (!file.type || file.type === 'video/mp4') &&
    file.size <= 90 * 1024 * 1024
  )
    void fragmentedType(file).then(stream).catch(native)
  else native()
  return () => {
    disposed = true
    el.onerror = null
    el.removeAttribute('src')
    if (el instanceof HTMLVideoElement) el.load()
    release()
  }
}
