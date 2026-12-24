import type { Segment, Song } from '../../audio/core.ts'
import { currentCue } from '../../phrase.ts'

export const phraseTag = (uid: string | undefined, key: number, tempo: number, range: Segment) =>
  [uid, key, tempo, ...range].join('/')

// The playhead returns to the beginning of a loop. Keep the singer's
// selection distinct from that clock and from other keys, tempos or takes.
export function rememberMora(
  c: { drafts: Map<string, string>; key: number; tempo: number },
  song: Song,
  t: number,
  range: Segment,
) {
  const cues = song.lyrics?.cues
  if (!cues || t < range[0] || t >= range[1]) return
  const index = currentCue(cues, t)
  const cue = cues[index]
  if (!cue || (cue.lang && cue.lang !== 'ja')) return
  const onsets = cue.marks ?? cue.mora?.map((m) => cue.t + m.offset)
  const part = onsets ? onsets.findIndex((at) => Math.abs(t - at) < 1e-6) : 0
  if (part < 0) return
  const tag = phraseTag(song.uid, c.key, c.tempo, range)
  c.drafts.set('jp-slot/' + tag, index + '-' + part)
  const first = Math.max(0, currentCue(cues, range[0]))
  if (index >= first + 5) c.drafts.set('phrase-start', tag + '/' + Math.max(first, index - 2))
  else if (c.drafts.get('phrase-start')?.startsWith(tag + '/')) c.drafts.delete('phrase-start')
}
