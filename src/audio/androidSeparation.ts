import { neriSamples } from './separate.ts'
type Bridge = {
  postMessage(data: string | ArrayBuffer): void
  onmessage: ((message: MessageEvent<string | ArrayBuffer>) => void) | null
}

// Both the foreground app and the background processing document use the
// packaged Neri service. Only PCM crosses the bridge, never model bytes.
export function androidSeparation(serial: boolean, retry: () => void) {
  const channel = (globalThis as { StvorhySeparation?: Bridge }).StvorhySeparation
  if (!channel) return
  const chunk = 256 * 1024
  let active = false
  let recovered = false
  let closed = false
  function exchange(data: string | ArrayBuffer) {
    return new Promise<string | ArrayBuffer>((resolve, reject) => {
      if (closed) return reject(Error('취소'))
      channel!.onmessage = ({ data }) => {
        channel!.onmessage = null
        if (data === 'failed') reject(Error('보컬 분리 결과가 올바르지 않습니다.'))
        else resolve(data)
      }
      channel!.postMessage(data)
    })
  }
  async function infer(input: Float32Array<ArrayBuffer>) {
    if (!active) {
      await exchange(recovered ? 'cpu' : serial ? 'serial' : 'open')
      active = true
    }
    const bytes = input.buffer
    for (let i = 0; i < bytes.byteLength; i += chunk) await exchange(bytes.slice(i, i + chunk))
    await exchange('run')
    const result = new Uint8Array(neriSamples * 4)
    for (let i = 0; i < result.length; i += chunk) {
      const part = await exchange('read')
      if (typeof part === 'string' || part.byteLength !== Math.min(chunk, result.length - i))
        throw Error('보컬 분리 결과가 올바르지 않습니다.')
      result.set(new Uint8Array(part), i)
    }
    return new Float32Array(result.buffer)
  }
  return {
    async run(input: Float32Array<ArrayBuffer>) {
      if (input.length !== neriSamples * 2) throw Error('보컬 분리 입력 길이가 올바르지 않습니다.')
      return retryBlock(
        () => infer(input),
        () => {
          active = false
          if (!closed) channel.postMessage('close')
          if (closed || recovered) return false
          recovered = true
          retry()
          return true
        },
      )
    },
    close() {
      closed = true
      channel.onmessage = null
      channel.postMessage('close')
    },
  }
}

// A failure replays the intact source window only once per import.
export async function retryBlock<T>(run: () => Promise<T>, reset: () => boolean) {
  try {
    return await run()
  } catch (error) {
    if (!reset()) throw error
    return run().catch((second) => {
      reset()
      throw second
    })
  }
}
