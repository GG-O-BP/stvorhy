import { useMemo, type DependencyList } from 'react'
import type { Studio } from './studio.ts'

// Switching the visible lead must not segment a long guide or score a take
// again. Only compute a lead when first shown. Drop both values with their
// input tracks, tuning or take revision, including live updates.
export function useGuideMemo<T>(s: Studio, compute: () => T, deps: DependencyList): T {
  const slots = useMemo<Partial<Record<'A' | 'B', T>>>(
    () => ({}),
    [s.song.guide?.frames, s.song.duet?.frames, ...deps],
  )
  const lead = s.pitchSolo === 'B' ? 'B' : 'A'
  return (slots[lead] ??= compute())
}
