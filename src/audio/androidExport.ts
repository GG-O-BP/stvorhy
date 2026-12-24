import { invoke } from '@tauri-apps/api/core'

// Android Tauri's normal binary IPC serializes typed arrays as JSON numbers.
// At most one 192 KiB piece (256 KiB base64) is in transit at a time.
export const chunkSize = 192 * 1024
export type WriteCommand = (message: Record<string, unknown>) => Promise<void>

export class ExportError extends Error {
  constructor() {
    super('파일을 저장하지 못했습니다. 저장 공간과 네트워크 연결을 확인하세요.')
  }
}

export function nativeExport(token: string) {
  return async (status: Record<string, unknown>) => {
    try {
      const result = await invoke<{ saved: boolean } | null>('android_processing', {
        action: 'exportFile',
        token,
        status,
      })
      if (result?.saved === false) throw new DOMException('작업을 취소했습니다.', 'AbortError')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new ExportError()
    }
  }
}

export function base64(data: Uint8Array) {
  const bytes = data as Uint8Array & { toBase64?(): string }
  if (bytes.toBase64) return bytes.toBase64()
  let raw = ''
  for (let i = 0; i < data.length; i += 8192) raw += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(raw)
}

export class ExportWriter {
  private size = 0
  readonly send: WriteCommand
  private readonly signal: AbortSignal
  constructor(send: WriteCommand, signal: AbortSignal) {
    this.send = send
    this.signal = signal
  }

  async write(data: Uint8Array, position = this.size) {
    for (let i = 0; i < data.byteLength; i += chunkSize) {
      this.signal.throwIfAborted()
      const part = data.subarray(i, i + chunkSize)
      await this.send({ operation: 'write', position: position + i, data: base64(part) })
    }
    this.size = Math.max(this.size, position + data.byteLength)
  }

  // A media File already owns its bytes. Only materialize the next IPC
  // payload once Android has acknowledged the current one.
  async writeBlob(blob: Blob) {
    for (let pos = 0; pos < blob.size; pos += chunkSize) {
      this.signal.throwIfAborted()
      await this.write(new Uint8Array(await blob.slice(pos, pos + chunkSize).arrayBuffer()))
    }
  }

  async reset() {
    await this.send({ operation: 'reset' })
    this.size = 0
  }

  async seal(name: string) {
    this.signal.throwIfAborted()
    await this.send({ operation: 'seal', name, size: this.size })
    this.size = 0
  }
}

export async function withExport(token: string, run: (send: WriteCommand) => Promise<void>) {
  const send = nativeExport(token)
  await send({ operation: 'begin' })
  try {
    await run(send)
  } finally {
    await send({ operation: 'discard' }).catch(console.warn)
  }
}
