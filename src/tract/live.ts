import { SR } from '../audio/core.ts'
import { desktopModels, desktopTract } from '../audio/desktop.ts'
import type { Studio } from '../studio.ts'
import { analyze, reference, voiced, blend, changed, combine } from './estimate.ts'

export type Display = {
  shape: Float32Array
  strength: number
  engine: 'reference' | 'atlas' | 'tensortract2'
}
export const inactive: Display = { shape: reference, strength: 0, engine: 'reference' }

export const uncertain: Display = { ...inactive }
// A view subscribes to existing transport ticks. The monitor can roll its
// buffer forward, so only bufferedHead indexes PCM. head is absolute in this run.
export function watchTract(s: Studio, render: (frame: Display) => void) {
  const controller = new AbortController()
  const { signal } = controller
  let enabled = false,
    busy = false
  let emphasis = 0,
    onset: number | undefined,
    last = 0,
    previous: Float32Array = reference,
    sent = -Infinity
  let result: { at: number; points: Float32Array; preview: Float32Array } | undefined
  if (s.liveOn)
    void desktopModels(signal)
      .then((models) => {
        enabled = models.has('tract')
      })
      .catch(() => {})

  function reset(display: Display) {
    previous = reference
    onset = undefined
    emphasis = 0
    last = 0
    sent = -Infinity
    result = undefined
    render(display)
  }

  function update() {
    const track = s.song.student,
      end = s.bufferedHead,
      now = s.head / SR
    if (
      s.layout !== 'tract' ||
      !s.liveOn ||
      !track ||
      s.countIn ||
      !voiced(s.student, track.start + end / SR, s.prefs.gate) ||
      s.time - s.start - now - s.prefs.latency / 1000 > 0.22
    ) {
      reset(inactive)
      return
    }
    if (now === last) return
    const dt = now - last
    const measurement = analyze(track.samples, end, s.student?.hz)
    if (!measurement || measurement.strength < 0.12) {
      reset(uncertain)
      return
    }
    last = now
    onset ??= now
    // A partial attack can temporarily resemble a harmonic series.
    if (now - onset < 0.04) {
      render(uncertain)
      return
    }
    const { shape: preview, strength } = measurement
    // A direct model call is optional. Keep just the latest window and reject
    // responses that cross a rest, a new take, or a change of vowel.
    if (enabled && !busy && end >= 0.4 * SR && now - sent >= 0.15) {
      sent = now
      busy = true
      void desktopTract(track.samples.subarray(end - 0.4 * SR, end), signal)
        .then((points) => {
          if (!signal.aborted && sent === now && s.song.student === track)
            result = { at: now, points, preview }
        })
        .catch(() => {
          enabled = false
        })
        .finally(() => {
          busy = false
        })
    }
    if (result && (now - result.at > 0.65 || now < result.at || changed(result.preview, preview)))
      result = undefined
    const correction = result ? combine(preview, result.points) : undefined
    const next = correction?.shape ?? preview
    const target = strength * (correction?.agreement === undefined ? 1 : 0.66 + 0.34 * correction.agreement)
    const mix = previous === reference || dt <= 0 ? 1 : 1 - Math.exp(-dt / 0.065)
    previous = mix === 1 ? next : blend(previous, next, mix)
    emphasis += (target - emphasis) * mix
    render({ shape: previous, strength: emphasis, engine: correction ? 'tensortract2' : 'atlas' })
  }
  update()
  const unsubscribe = s.subscribe(update)
  return () => {
    unsubscribe()
    controller.abort()
  }
}
