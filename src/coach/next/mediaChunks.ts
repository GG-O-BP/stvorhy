// WebM may reserve headers or flush full blocks before earlier partial ones.
// Keep immutable Blob parts so the muxer can immediately reuse its workspace.
export class MediaChunks {
  readonly block = 1024 * 1024
  private pages: Blob[] = []

  write(position: number, data: Uint8Array<ArrayBuffer>) {
    if (!Number.isSafeInteger(position) || position < 0) throw RangeError('WebM position')
    for (let from = 0; from < data.length;) {
      const index = Math.floor(position / this.block)
      const offset = position % this.block
      const size = Math.min(this.block - offset, data.length - from)
      const old = this.pages[index]
      const part = data.subarray(from, from + size)
      if (!offset && (!old || old.size <= size)) this.pages[index] = new Blob([part])
      else {
        const previous = old ?? new Blob()
        this.pages[index] = new Blob([
          previous.slice(0, offset),
          new Uint8Array(Math.max(0, offset - previous.size)),
          part,
          previous.slice(offset + size),
        ])
      }
      from += size
      position += size
    }
  }

  get parts() {
    const result: Blob[] = []
    for (let i = 0; i < this.pages.length; i++) {
      const page = this.pages[i]
      if (page) result.push(page)
      if (i + 1 < this.pages.length && page?.size !== this.block)
        result.push(new Blob([new Uint8Array(this.block - (page?.size ?? 0))]))
    }
    return result
  }
}
