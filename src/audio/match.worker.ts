import { match, signature, type Signature } from './match.ts'
import { isolateOriginal } from './refine.ts'
let ref: Signature | undefined
let retry: Signature | undefined
self.onmessage = async ({ data }) => {
  const progress = (n: number) => self.postMessage({ stage: '반주 준비', progress: n })
  try {
    if (data.supplied) {
      const result = isolateOriginal(data.mix, data.supplied, (stage, progress) =>
        self.postMessage({ stage, progress }),
      )
      const { guide, supplied, reference } = result
      self.postMessage(
        { done: true, ...result },
        {
          transfer: [
            guide.buffer,
            supplied.buffer,
            reference.chroma.buffer,
            reference.attack.buffer,
            reference.onsets.buffer,
          ] as ArrayBuffer[],
        },
      )
    } else if (data.capture) {
      const reference = signature(data.capture, progress)
      self.postMessage(
        { done: true, reference },
        { transfer: [reference.chroma.buffer, reference.attack.buffer, reference.onsets.buffer] },
      )
    } else if (data.backing && ref) {
      const bed = signature(data.backing, (n) => progress((data.fallback ? 0 : 0.35) + 0.35 * n))
      const result = match(ref, bed, data.limit, (n) => progress((data.fallback ? 0.35 : 0.7) + 0.3 * n))
      if (data.fallback && !result.timing) {
        retry = bed
        ref = undefined
        self.postMessage({ next: 2 })
      } else self.postMessage({ done: true, result })
    } else if (retry) {
      const vocal = signature(data.guide, (n) => progress(0.65 + 0.2 * n))
      const result = match(vocal, retry, data.limit, (n) => progress(0.85 + 0.15 * n))
      self.postMessage({ done: true, result })
    } else {
      ref = data.reference ?? signature(data.guide, (n) => progress(0.35 * n))
      self.postMessage({ next: 1 })
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
