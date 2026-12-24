import { SR, step, type AI } from './core.ts'
import { sample16, refine, type Refinement } from './dsp.ts'
import { classifier, swift } from './models.ts'

const styleInput = new Float32Array(4000)
let pitchInput = new Float32Array(0)
let pitch: Awaited<ReturnType<typeof swift>> | undefined
let style: Awaited<ReturnType<typeof classifier>> | undefined

function openStyle(port?: MessagePort) {
  return classifier(
    port
      ? (bins) =>
          new Promise<AI['timbre']>((resolve, reject) => {
            const timer = setTimeout(reject, 2500)
            port.onmessage = ({ data }) => {
              clearTimeout(timer)
              if (data) resolve(data)
              else reject()
            }
            port.postMessage(bins, [bins.buffer as ArrayBuffer])
          })
      : undefined,
  )
}

self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      if (data.init === 'voice') {
        // One CPU runtime on small devices. Both reads must settle before
        // acknowledging startup, even if only one model is available.
        const [a, b] = await Promise.allSettled([swift(), openStyle(data.native)])
        if (a.status === 'fulfilled') pitch = a.value
        if (b.status === 'fulfilled') style = b.value
        self.postMessage({ ready: true, pitch: !!pitch, style: !!style })
        return
      }
      if (data.init === 'pitch') pitch = await swift()
      else style = await openStyle(data.native)
      self.postMessage({ ready: true })
      return
    }
    const { pcm, run, end } = data
    const buffer = pcm.buffer
    if (data.frames && pitch) {
      const frames: Refinement[] = data.frames
      const steps = Math.ceil((end - frames[0].t) / step) + 11
      const length = steps * 256
      if (pitchInput.length < length) pitchInput = new Float32Array(length)
      const input = sample16(pcm, SR, pcm.length - (steps * step * SR) / 2, pitchInput.subarray(0, length))
      const result = await pitch(input)
      for (const f of frames) {
        const i = Math.round(steps + (f.t - end) / step)
        refine(f, result.pitch[i], result.confidence[i])
      }
      self.postMessage({ refined: frames, run, buffer }, { transfer: [buffer] })
    } else if (!data.frames && style) {
      const ai = await style(sample16(pcm, SR, pcm.length - 0.125 * SR, styleInput))
      self.postMessage({ ai, end, run, buffer }, { transfer: [buffer] })
    }
  } catch (e) {
    console.warn(e)
    self.postMessage({ error: true, model: data.frames ? 'pitch' : 'style' })
  }
}
