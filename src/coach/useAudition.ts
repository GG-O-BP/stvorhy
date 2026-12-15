import { useEffect, useRef, useState } from 'react'
import { type Segment, type Track } from '../audio/core.ts'
import { read, type Summary } from '../history.ts'
import type { Studio } from '../studio.ts'
import { excerpt } from './listening.ts'

// All review transports share a request counter. A previous take can still
// be loading from IndexedDB after the singer selects a different syllable.
export type Audition = ReturnType<typeof useAudition>
export function useAudition(s: Studio, range: Segment, basis: string) {
  const request = useRef(0)
  const sample = useRef<Float32Array | undefined>(undefined)
  const [label, set] = useState('')
  const [a, b] = range
  const cancel = () => {
    request.current++
    if (sample.current && sample.current === s.filtered?.samples) s.stop()
    sample.current = undefined
  }
  useEffect(() => cancel, [s, s.song, a, b, basis])
  const playing = sample.current && s.filtered?.samples === sample.current ? label : undefined
  const listen = async (title: string, source: Track | Summary, cut: Segment) => {
    if (s.waiting || s.liveOn || s.stage || s.coach.run) return
    cancel()
    if (title === playing) return
    s.stop()
    const token = request.current
    const current = s.current
    let track: Track | undefined
    if ('id' in source) {
      track = (await read(source.id))?.student
      if (
        token !== request.current ||
        s.current !== current ||
        s.mode ||
        !s.coach.related.some((n) => n.id === source.id)
      )
        return
    } else track = source
    const clip = track && excerpt(track, cut)
    if (!clip) return s.notify('이 범위에 들을 수 있는 소리가 없습니다.')
    sample.current = clip
    set(title)
    s.playFiltered(clip, cut)
  }
  return {
    playing,
    cancel,
    play: (title: string, source: Track | Summary, cut: Segment) =>
      void listen(title, source, cut).catch(s.error),
  }
}
