import { audioClock, barPositions } from '../score.ts'
import { beatMap } from '../meter.ts'
import { blank, type Assignment, type Setting } from '../book.ts'
import type { Song, Segment } from '../../audio/core.ts'
import { pack } from '../transfer.ts'
import type { Summary } from '../../history.ts'
export type Pupil = { alias: string; key: number; part: string; criteria: string }
export function individualTask(setting: Setting, p: Pupil, goal: string, group: string): Assignment {
  return {
    ...setting,
    id: crypto.randomUUID(),
    origin: group,
    key: p.key,
    backingKey: (setting.backingKey ?? setting.key) + p.key - setting.key,
    part: p.part,
    goal,
    criteria: p.criteria,
    due: '',
    repeats: 1,
    initialKey: setting.key,
    initialBed: setting.backingKey,
  }
}
export function taskMaterial(song: Song) {
  const { guide, backing, kind, duration, uid, name, lyrics, sheet, pulse, groove } = song
  return {
    song: {
      guide,
      backing,
      kind: kind === '예시' ? '트레이닝' : kind,
      duration,
      uid,
      name,
      lyrics,
      sheet,
      pulse,
      groove,
    },
  }
}
export async function isolatedTask(task: Assignment, song: Song) {
  const book = blank()
  book.tasks = [task]
  book.part = task.part ?? ''
  return pack({ version: 1, mode: '과제', book, entries: [], assets: [[task.id, taskMaterial(song)]] })
}
export function stateOf(task: Assignment) {
  return !task.submission ? 0 : task.reply ? 3 : task.prior?.length ? 2 : 1
}
export type Participation = { id: string; consent: boolean; task: Assignment; takes: Summary[] }
type Window = { bar: number; range: Segment; timed: boolean }
function windows(scope: Segment, seconds: number): Window[] {
  if (!(seconds > 0 && Number.isFinite(seconds))) return []
  const n = Math.min(20000, Math.ceil((scope[1] - scope[0]) / seconds - 1e-8))
  return Array.from({ length: n }, (_, i) => ({
    bar: i + 1,
    timed: false,
    range: [scope[0] + i * seconds, Math.min(scope[1], scope[0] + (i + 1) * seconds)],
  }))
}
export function lessonBars(
  song: Pick<Song, 'sheet' | 'pulse' | 'groove'> | undefined,
  scope: Segment,
  rate = 1,
): Window[] {
  let times: number[] = []
  if (song?.sheet) {
    times = barPositions(song.sheet).map(audioClock(song.sheet))
  } else if (song?.pulse) {
    const { events, time } = beatMap(song.pulse)
    times = events
      .filter((e) => !e.beat && !e.sub)
      .map((e) => e.time)
      .concat(time)
  } else if (song?.groove) {
    const { text, bpm } = song.groove
    times = Array.from({ length: text.trim().split(/\s+/).length + 1 }, (_, i) => 0.3 + (240 * i) / bpm)
  }
  if (times.length < 2) return windows(scope, 2)
  return times.slice(1).flatMap((t, i) => {
    const a = Math.max(scope[0], times[i] / rate),
      b = Math.min(scope[1], t / rate)
    return b - a < 1e-5 ? [] : [{ bar: i + 1, range: [a, b] as Segment, timed: true }]
  })
}
export function classBars(rows: Participation[], scope: Segment, map: number | Window[]) {
  const slices = typeof map === 'number' ? windows(scope, map) : map
  // Whole-take holds and full retakes cannot identify a difficult *bar*.
  // One vote per consenting student per category, regardless of attempts.
  const groups = rows
    .filter((x) => x.consent)
    .map((x) => ({ ...x, takes: x.takes.filter((t) => t.taskId === x.task.id && t.conditions) }))
  return slices
    .flatMap((z) => {
      const [start, end] = z.range,
        people = new Set<string>()
      let tries = 0,
        held = 0,
        pitch = 0,
        rhythm = 0
      for (const v of groups) {
        if (people.has(v.id)) continue
        const f = v.takes.filter((t) => {
          const a = t.conditions!,
            k = (a.tempo || 1) / (v.task.tempo || 1)
          return a.range[0] * k < end && a.range[1] * k > start
        })
        if (!f.length) continue
        people.add(v.id)
        let repeated = false,
          hold = false,
          high = false,
          late = false
        for (const t of f) {
          if (t.observation?.assessment?.reason) continue
          const c = t.conditions!,
            k = (c.tempo || 1) / (v.task.tempo || 1)
          const covers = (a: number, b: number) => a * k < end && b * k > start
          if (f.length > 1 && (c.range[0] * k > scope[0] + 0.04 || c.range[1] * k < scope[1] - 0.04))
            repeated = true
          const edit = t.edits
            ?.filter((e) => ['보류', '확인', '제외'].includes(e.action) && covers(...e.range))
            .at(-1)
          if (edit?.action === '보류') hold = true
          if (edit) continue
          for (const issue of t.observation?.issues ?? []) {
            if (!covers(issue.start, issue.end)) continue
            if (issue.kind === 'pitch') high = true
            else if (issue.kind === 'rhythm') late = true
            else if (issue.kind === 'hold') hold = true
          }
        }
        tries += Number(repeated)
        held += Number(hold)
        pitch += Number(high)
        rhythm += Number(late)
      }
      return people.size >= 5
        ? [
            {
              ...z,
              students: people.size,
              tries,
              held,
              pitch,
              rhythm,
              difficulty: (tries + held + pitch + rhythm) / people.size,
            },
          ]
        : []
    })
    .sort((a, b) => b.difficulty - a.difficulty || a.bar - b.bar)
}
