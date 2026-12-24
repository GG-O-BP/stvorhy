import type { Studio } from '../../studio.ts'
import { passages } from '../notes.ts'
export type PedalAction = 'record' | 'retry' | 'next' | 'stop'
export function perform(s: Studio, action: PedalAction) {
  if (s.modal || s.screenLocked || s.stage || s.waiting) return
  if (action === 'stop') {
    s.coach.cancelTransition()
    s.stop()
    return
  }
  if (s.coach.recital) {
    const r = s.coach.recital
    if (r.pending) s.queueStage()
    else if (!s.mode) {
      s.coach.cancelTransition()
      s.play()
    } else if (action === 'next') {
      if (s.coach.book.sets[r.index + 1]) s.queueStage('wait')
    } else s.queueStage(action === 'retry' ? 'chorus' : 'bridge')
    return
  }
  if (action === 'record') {
    s.play('record')
    return
  }
  if (s.coach.run?.prompter != null && action === 'next') {
    const r = s.coach.run,
      lines = s.song.lyrics?.cues ?? []
    r.manualLine = Math.min(
      lines.length - 1,
      (r.manualLine ?? lines.reduce((n, c, i) => (c.t <= s.time ? i : n), -1)) + 1,
    )
    s.emit()
    return
  }
  if (s.liveOn) {
    s.stop()
    return
  }
  if (action === 'retry') {
    s.seek(s.loop?.[0] ?? s.current?.conditions?.range[0] ?? 0)
    s.play('record')
    return
  }
  const next = passages(s.song.guide?.frames ?? [], [0, s.duration]).find((v) => v.start > s.time + 0.15)
  if (next) s.seek(next.start)
}
