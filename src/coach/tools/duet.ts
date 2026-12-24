import { at, midi, SR, type Segment, type Track } from '../../audio/core.ts'
import { type Alignment } from '../inputPair.ts'
import { selectedFrames, voiced } from '../analysis.ts'
export type Duet = { channels: Float32Array[]; warnings: Segment[]; alignment: Alignment }
export function twoChannelCapture(
  ctx: AudioContext,
  meters: AnalyserNode[],
  mute: GainNode,
  signal: AbortSignal,
) {
  const merger = ctx.createChannelMerger(2)
  meters.forEach((node, i) => node.connect(merger, 0, i))
  const tap = ctx.createScriptProcessor(4096, 2, 1)
  merger.connect(tap)
  tap.connect(mute)
  const chunks: Float32Array[][] = [[], []]
  tap.onaudioprocess = (e) => {
    if (signal.aborted || chunks[0].length * 4096 > ctx.sampleRate * 1800) return
    chunks.forEach((row, i) => row.push(e.inputBuffer.getChannelData(i).slice()))
  }
  signal.addEventListener(
    'abort',
    () => {
      tap.onaudioprocess = null
      tap.disconnect()
      merger.disconnect()
    },
    { once: true },
  )
  return async () => {
    const count = chunks[0].length * 4096
    if (count < ctx.sampleRate * 0.2) throw RangeError('≥ 0.2 s')
    const render = new OfflineAudioContext(2, Math.floor((count * SR) / ctx.sampleRate), SR)
    const buf = render.createBuffer(2, count, ctx.sampleRate),
      player = render.createBufferSource()
    chunks.forEach((row, i) => row.forEach((x, j) => buf.getChannelData(i).set(x, j * 4096)))
    player.buffer = buf
    player.connect(render.destination)
    player.start()
    const result = await render.startRendering()
    return [result.getChannelData(0).slice(), result.getChannelData(1).slice()]
  }
}
export function partDrift(
  a: Track,
  b: Track,
  r: Segment,
  model: Track | undefined,
  interval: number,
  ignore: Segment[],
) {
  const rows: {
    range: Segment
    kind: 'unison' | 'away' | 'back' | 'other' | 'bleed'
    actual: number
    expected: number
  }[] = []
  let away = false
  for (const f of selectedFrames(a.frames, r)) {
    const other = at(b.frames, f.t),
      goal = at(model?.frames, f.t)
    if (
      !voiced(f) ||
      !voiced(other) ||
      Math.abs(f.t - other.t) > 0.023 ||
      ignore.some((x) => x[0] <= f.t && f.t < x[1])
    )
      continue
    const actual = midi(other.hz) - midi(f.hz),
      expected = model ? (voiced(goal) ? midi(goal.hz) - midi(f.hz) : NaN) : interval
    if (!Number.isFinite(expected)) continue
    const kind =
      f.leak || other.leak
        ? 'bleed'
        : Math.abs(expected) < 0.5 && Math.abs(actual) < 0.5
          ? 'unison'
          : Math.abs(actual) < 0.5 && Math.abs(expected) > 1
            ? 'away'
            : Math.abs(actual - expected) < 0.55 && away
              ? 'back'
              : Math.abs(actual - expected) > 1
                ? 'other'
                : undefined
    if (!kind) continue
    const last = rows.at(-1)
    if (last && last.kind === kind && f.t - last.range[1] < 0.04) last.range[1] = f.t + 0.016
    else rows.push({ range: [f.t, f.t + 0.016], kind, actual, expected })
    if (kind === 'away') away = true
    if (kind === 'back' && last?.kind === 'back' && last.range[1] - last.range[0] > 0.1) away = false
  }
  return rows.filter((v) => v.range[1] - v.range[0] >= 0.08)
}
