import { at, midi, step, type Segment, type Song } from '../audio/core.ts'
import { guideNotes } from '../phrase.ts'
import type { Session } from './session.ts'
import { piano, type Tone } from './piano.ts'

type Group = { tones: Tone[]; name: string; range: Segment }
export type Link = { id: string; label: string; source: string; index: number; passed?: boolean }
export type Chain = {
  id: string
  source: string
  groups: Group[]
  phrase: Segment
  context: Segment
  index: number
  tempo: number
  rhythm: boolean
  restore?: () => void
}
export function groups(
  song: Song,
  range: Segment,
  a4: number,
  size: number,
  tempo: number,
  text: string,
  rhythm: boolean,
) {
  const f = song.guide?.frames
  const all = guideNotes(f, a4)
  const notes = all
    .filter((n) => n.end + step > range[0] && n.t < range[1])
    .map((n) => ({
      start: Math.max(n.t, range[0]),
      end: Math.min(n.end + step, range[1]),
      note: Math.round(midi(at(f, n.t)!.hz, a4)),
      label: n.text,
    }))
    .filter((n) => n.end - n.start >= 0.06)
  const result: Group[] = []
  if (![2, 3].includes(size) || tempo < 0.5 || tempo > 1) throw Error('두세 음과 50~100% 속도를 선택하세요.')
  if (notes.length < 2 || notes.length > 24 || range[1] - range[0] > 45) return result
  for (let i = 0; i < notes.length; i += size) {
    // Reuse the preceding pitch in a final singleton to keep a real interval.
    const group = notes.slice(notes.length - i === 1 ? i - 1 : i, i + size)
    const t = group[0].start
    const tones = group.map((n) => ({
      start: 0.2 + (n.start - t) / tempo,
      end: 0.2 + (n.end - t) / tempo,
      note: rhythm ? notes[0].note : n.note,
      text: rhythm ? '타' : text || '아',
    }))
    result.push({ tones, name: group.map((n) => n.label).join(' → '), range: [t, group.at(-1)!.end] })
  }
  return result
}
export function context(song: Song, range: Segment, bpm: number): Segment {
  const margin = 240 / bpm
  const cues = song.lyrics?.cues ?? []
  const before = cues.filter((c) => c.t < range[0] && c.t >= range[0] - margin)
  const after = cues.filter((c) => c.t > range[1] && c.t <= range[1] + margin)
  return [
    before[0]?.t ?? Math.max(0, range[0] - margin),
    after.at(-1)?.t ?? Math.min(song.duration, range[1] + margin),
  ]
}
export function label(chain: Chain, index: number) {
  return (
    chain.groups[index]?.name ??
    ['원래 가사로 연결', '앞뒤까지 이어 부르기', '가이드 없이 확인'][index - chain.groups.length]
  )
}
export function performChain(c: Session, chain: Chain, index: number) {
  if (c.run || c.s.liveOn || index < 0 || index >= chain.groups.length + 3) return
  const s = c.s
  s.stop()
  chain.restore?.()
  chain.restore = undefined
  if (s.song.uid !== chain.source) return
  const group = chain.groups[index]
  chain.index = index
  const name = label(chain, index)
  if (group) {
    const song = piano(group.tones, '나눠 부르기 · ' + name, s.prefs.a4, 'group-' + chain.id + '-' + index)
    c.practice(song, Math.max(40, Math.round(s.prefs.bpm * chain.tempo)), true)
    chain.restore = c.before
  } else {
    s.setLoop(index === chain.groups.length ? chain.phrase : chain.context, true)
    c.layer = undefined
    s.mix.guide = index === chain.groups.length + 2 ? 0 : 0.55
  }
  c.chain = chain
  c.start({
    rounds: 1,
    rest: 0,
    increase: 0,
    fade: false,
    echo: !!group,
    replay: false,
    role: '수강생',
    intent: group && chain.rhythm ? '리듬만' : '따라 부르기',
    link: { id: chain.id, source: chain.source, label: name, index },
  })
}
