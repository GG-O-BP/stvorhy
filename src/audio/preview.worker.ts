import { SR, vibrato, type Frame } from './core.ts'
import { frame, PitchState } from './dsp.ts'

// This worker never loads a model or waits for inference.
const history: Frame[] = []
const state = new PitchState()
let run = -1

self.onmessage = ({ data }) => {
  const { pcm, t, gate } = data
  if (data.run !== run) {
    run = data.run
    history.length = 0
    state.time = -Infinity
  }
  const point = frame(pcm, SR, pcm.length - 0.032 * SR, t - 0.032, gate, state)
  history.push(point)
  if (history.length > 48) history.shift()
  point.vibrato = vibrato(history, gate)
  self.postMessage({ frame: point, run, gate, pcm }, { transfer: [pcm.buffer] })
}
