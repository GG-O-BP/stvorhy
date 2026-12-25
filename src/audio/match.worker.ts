import { match, signature, type Signature } from './match.ts'
import { originalTiming, correctClock } from './originalTiming.ts'
import { refineVocals } from './refine.ts'
import { SR } from './core.ts'
import { stretch } from './mix.ts'

let ref: Signature | undefined
let retry: Signature | undefined
self.onmessage = async ({ data }) => {
  const progress = (n: number) => self.postMessage({ stage: '반주 준비', progress: n })
  try {
    if (data.supplied) {
      let guide: Float32Array = data.guide
      let supplied: Float32Array = data.supplied
      const backing: Float32Array = data.backing
      const status = (progress: number) => self.postMessage({ stage: '반주 타이밍 자동 보정', progress })
      const reference = signature(backing, (n) => status(n * 0.2))
      const bed = signature(supplied, (n) => status(0.2 + n * 0.2))
      const coarse = match(reference, bed, 60, (n) => status(0.4 + n * 0.3))
      // Reconstruct the original mono mix from the complementary stems.
      for (let i = 0; i < backing.length; i++) backing[i] += guide[i]
      const timing = originalTiming(backing, supplied, coarse)
      if (timing) {
        supplied = timing.precise
          ? correctClock(supplied, timing.rate)
          : await stretch(supplied, timing.rate, 0, 'backing', (n) => status(0.7 + 0.3 * n))
        if (timing.precise) {
          const report = (progress: number) => self.postMessage({ stage: '동일 반주로 보컬 정제', progress })
          report(0)
          guide = refineVocals(backing, guide, supplied, -Math.round(timing.offset * SR), report)
        }
      }
      self.postMessage(
        {
          done: true,
          guide,
          supplied,
          reference,
          timing,
          refined: guide === backing,
        },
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
    self.postMessage({ error: String(error) })
  }
}
