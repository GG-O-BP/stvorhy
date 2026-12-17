import { rawFeatures } from './cfp.ts'

self.onmessage = ({ data }) => {
  const { pcm, first, count, reuse } = data
  rawFeatures(pcm, first, count, reuse)
  self.postMessage(reuse, { transfer: [reuse.buffer] })
}
