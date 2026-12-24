// WebKitGTK 2.54 can terminate its web process in VideoDecoder.configure for
// VP8. Keep frames compressed and route them through its WebM playback pipeline.
// https://www.w3.org/TR/mse-byte-stream-format-webm/
const text = new TextEncoder()
const mime = 'video/webm; codecs="vp8"'
export const supportsWebM = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(mime)
const bytes = (...v: number[]) => Uint8Array.of(...v)
function join(...pieces: Uint8Array[]) {
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0))
  let start = 0
  for (const part of pieces) {
    out.set(part, start)
    start += part.length
  }
  return out
}
function tag(id: number, ...parts: Uint8Array[]) {
  const size = parts.reduce((n, p) => n + p.length, 0)
  const mark =
    id < 256
      ? bytes(id)
      : id < 65536
        ? bytes(id >> 8, id)
        : id < 16777216
          ? bytes(id >> 16, id >> 8, id)
          : bytes(id >> 24, id >> 16, id >> 8, id)
  const len =
    size < 127
      ? bytes(128 | size)
      : size < 16383
        ? bytes(64 | (size >> 8), size)
        : bytes(32 | (size >> 16), size >> 8, size)
  return join(mark, len, ...parts)
}
export function webmInit(data: Uint8Array) {
  if (data.length < 10 || data[0] & 1 || data[3] !== 0x9d || data[4] !== 1 || data[5] !== 42) return
  const width = data[6] | ((data[7] & 63) << 8),
    height = data[8] | ((data[9] & 63) << 8)
  if (!width || !height || width * height > 3840 * 2160) return
  const app = text.encode('Stvorhy')
  const ebml = tag(
    0x1a45dfa3,
    tag(0x4286, bytes(1)),
    tag(0x42f7, bytes(1)),
    tag(0x42f2, bytes(4)),
    tag(0x42f3, bytes(8)),
    tag(0x4282, text.encode('webm')),
    tag(0x4287, bytes(4)),
    tag(0x4285, bytes(2)),
  )
  const info = tag(0x1549a966, tag(0x2ad7b1, bytes(15, 66, 64)), tag(0x4d80, app), tag(0x5741, app))
  const dimensions = tag(0xe0, tag(0xb0, bytes(width >> 8, width)), tag(0xba, bytes(height >> 8, height)))
  const track = tag(
    0xae,
    tag(0xd7, bytes(1)),
    tag(0x73c5, bytes(1)),
    tag(0x83, bytes(1)),
    tag(0x86, text.encode('V_VP8')),
    dimensions,
  )
  return join(ebml, bytes(0x18, 0x53, 0x80, 0x67, 0xff), info, tag(0x1654ae6b, track))
}
export function webmCluster(data: Uint8Array, ms: number) {
  return tag(
    0x1f43b675,
    tag(0xe7, bytes(ms >> 24, ms >> 16, ms >> 8, ms)),
    tag(0xa3, bytes(129, 0, 0, data[0] & 1 ? 0 : 128), data),
  )
}

export class Pictures {
  private header?: Uint8Array<ArrayBuffer>
  private clusters: { bytes: Uint8Array<ArrayBuffer>; keyAt?: number }[] = []
  private first = 0
  private prunedAt = 0
  private keyAt = 0
  private waitingForKey = false
  private last = 0
  private node?: HTMLVideoElement
  private feed?: MediaSource
  private url = ''
  private sink?: SourceBuffer
  private fail: () => void
  constructor(fail: () => void) {
    this.fail = fail
  }
  attach(el: HTMLVideoElement) {
    const source = (this.feed = new MediaSource())
    this.node = el
    el.muted = true
    el.src = this.url = URL.createObjectURL(source)
    source.onsourceopen = () => {
      if (this.feed !== source || this.sink) return
      try {
        const sb = (this.sink = source.addSourceBuffer(mime))
        sb.onupdateend = this.flush
        sb.onerror = this.fail
        this.flush()
      } catch {
        this.fail()
      }
    }
    void el.play().catch(() => {})
    return () => this.detach()
  }
  detach() {
    if (this.feed) this.feed.onsourceopen = null
    if (this.sink) this.sink.onupdateend = this.sink.onerror = null
    if (this.node) {
      this.node.pause()
      this.node.removeAttribute('src')
      this.node.load()
      URL.revokeObjectURL(this.url)
    }
    this.clusters = []
    this.prunedAt = this.keyAt = 0
    this.waitingForKey = false
    this.header = this.node = this.sink = this.feed = undefined
  }
  private flush = () => {
    const sb = this.sink,
      el = this.node
    if (!sb || !el || sb.updating || this.feed?.readyState !== 'open') return
    try {
      const buf = sb.buffered
      if (buf.length) {
        const end = buf.end(buf.length - 1)
        if (end - el.currentTime > 0.38) el.currentTime = Math.max(buf.start(buf.length - 1), end - 0.12)
        // MSE removes dependent frames through the next decoding point.
        // Without a replacement it can empty the entire buffer, even when
        // only an old prefix was requested. Keep a keyframe already behind
        // the playhead and throttle repeated trims on updateend.
        const cut = Math.min(el.currentTime - 2, this.keyAt - 0.01)
        if (
          el.currentTime > this.prunedAt + 4 &&
          buf.start(0) < el.currentTime - 6 &&
          cut > buf.start(0) &&
          this.keyAt >= buf.start(buf.length - 1) &&
          this.keyAt < Math.min(el.currentTime, end)
        ) {
          this.prunedAt = el.currentTime
          sb.remove(0, cut)
          return
        }
      }
      const next = this.clusters.shift()
      if (next) {
        sb.appendBuffer(next.bytes)
        // Only count anchors actually sent to this sink. Several frames can
        // still be queued or dropped while the decoder catches up.
        if (next.keyAt !== undefined && next.keyAt >= this.keyAt + 0.5) this.keyAt = next.keyAt
      }
    } catch {
      this.fail()
    }
  }
  add(data: Uint8Array, stamp: number) {
    if (!data.length || data.length > 524288 || !Number.isSafeInteger(stamp) || stamp < 0) return
    const key = !(data[0] & 1)
    if (this.clusters.length > 48) {
      // Discard a stalled decoder's backlog. A live decoder must retain the
      // origin of its playback clock. A yet-to-open decoder can start fresh.
      if (!this.sink || this.clusters[0]?.bytes === this.header) this.header = undefined
      this.clusters = []
      this.waitingForKey = true
    }
    if (this.waitingForKey && !key) return
    if (key && this.header && !webmInit(data)) return
    if (!this.header) {
      if (!key) return
      this.header = webmInit(data)
      if (!this.header) return
      this.clusters.push({ bytes: this.header })
      this.first = stamp
      this.last = -1
    }
    const ms = Math.round((stamp - this.first) / 1000)
    if (ms <= this.last) return
    this.last = ms
    this.waitingForKey = false
    this.clusters.push({ bytes: webmCluster(data, ms), keyAt: key ? ms / 1000 : undefined })
    this.flush()
  }
}
