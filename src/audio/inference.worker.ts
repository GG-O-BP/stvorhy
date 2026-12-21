import { SR, step, type AI, type Frame } from './core.ts'
import { sample16, refine } from './dsp.ts'
import { classifier, swift } from './models.ts'

let pitch: Awaited<ReturnType<typeof swift>> | undefined
let style: Awaited<ReturnType<typeof classifier>> | undefined

self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      if (data.init === 'pitch') pitch = await swift()
      else {
        const port: MessagePort | undefined = data.native
        style = await classifier(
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
      self.postMessage({ ready: true })
      return
    }
    const { pcm, run, end } = data
    if (pitch) {
      const frames: Frame[] = data.frames
      const steps = Math.ceil((end - frames[0].t) / step) + 11
      const input = sample16(pcm, SR, pcm.length - (steps * step * SR) / 2, new Float32Array(steps * 256))
      const result = await pitch(input)
      for (const f of frames) {
        const i = Math.round(steps + (f.t - end) / step)
        refine(f, result.pitch[i], result.confidence[i])
      }
      self.postMessage({ refined: frames, run })
    } else if (style) {
      const ai = await style(sample16(pcm, SR, pcm.length - 0.125 * SR, new Float32Array(4000)))
      self.postMessage({ ai, end, run })
    }
  } catch (e) {
    console.warn(e)
    self.postMessage({ error: true })
  }
}
