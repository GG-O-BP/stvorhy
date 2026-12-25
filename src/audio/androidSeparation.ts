import { modelPart, modelPartSize } from './modelParts.ts'

declare const __ANDROID_MODEL_SIZES__: Record<string, number>
type Bridge = {
  postMessage(data: string | ArrayBuffer): void
  onmessage: ((message: MessageEvent<string | ArrayBuffer>) => void) | null
}

// Only the service's local processing document has this binary channel.
// Exchange one bounded piece at a time, including while loading the model.
export function androidSeparation(serial: boolean, retry: () => void) {
  const channel = (globalThis as { StvorhySeparation?: Bridge }).StvorhySeparation
  if (!channel || typeof __ANDROID_MODEL_SIZES__ === 'undefined') return
  const chunk = 512 * 1024
  let active = false
  let recovered = false
  let closed = false

  function exchange(data: string | ArrayBuffer) {
    return new Promise<string | ArrayBuffer>((resolve, reject) => {
      if (closed) return reject(Error('취소'))
      channel!.onmessage = ({ data }) => {
        channel!.onmessage = null
        if (data === 'failed') reject(Error('SC-Former 보컬 분리 결과가 올바르지 않습니다.'))
        else resolve(data)
      }
      channel!.postMessage(data)
    })
  }

  async function write(bytes: ArrayBuffer) {
    for (let i = 0; i < bytes.byteLength; i += chunk) await exchange(bytes.slice(i, i + chunk))
  }

  async function infer(input: Float32Array<ArrayBuffer>) {
    if (!active) {
      const path = '/models/sc-former-256.onnx'
      const size = __ANDROID_MODEL_SIZES__[path]
      if (!size) throw Error('분석 모델 파일을 확인하세요.')
      await exchange([serial || recovered ? 1 : 2, size].join('/'))
      for (let offset = 0; offset < size; offset += modelPartSize) {
        const response = await fetch(modelPart(path, offset))
        const part = response.ok && (await response.arrayBuffer())
        if (!part || part.byteLength !== Math.min(modelPartSize, size - offset))
          throw Error('분석 모델 파일을 확인하세요.')
        await write(part)
      }
      await exchange('open')
      active = true
    }
    await write(input.buffer)
    await exchange('run')
    // No part of the source block is overwritten until inference succeeds.
    const result = new Uint8Array(input.byteLength)
    for (let i = 0; i < result.length; i += chunk) {
      const part = await exchange('read')
      if (typeof part === 'string' || part.byteLength !== chunk)
        throw Error('SC-Former 보컬 분리 결과가 올바르지 않습니다.')
      result.set(new Uint8Array(part), i)
    }
    return new Float32Array(result.buffer)
  }

  return {
    async run(input: Float32Array<ArrayBuffer>) {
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

// The retry budget belongs to the job, not each individual block.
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
