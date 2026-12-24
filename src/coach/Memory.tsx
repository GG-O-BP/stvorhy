import { Command } from '../Command.tsx'
import { ui, term } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { noteName } from '../audio/core.ts'
import { guideNotes } from '../phrase.ts'
import { piano } from './piano.ts'
import { single } from './session.ts'
import { Box, Field, Num, type Props } from './fields.tsx'
const examples = [
  { name: '작은별 · 첫 도약', notes: [60, 67, 67, 69, 69, 67] },
  { name: '기쁨의 송가 · 세 번째 음으로', notes: [64, 65, 67, 67, 65, 64] },
  { name: '자장가 · 브람스', notes: [64, 67, 64, 64, 67] },
  { name: '성자의 행진 · 시작', notes: [60, 64, 65, 67] },
  { name: '종소리 · 한 음 반복', notes: [64, 64, 64, 64, 64, 64] },
  { name: '비행기 · 첫 두 음', notes: [64, 62, 60, 62, 64, 64, 64] },
]
export function Memory({ s }: Props) {
  const c = s.coach,
    a = s.prefs.a4
  const [title, set] = useState(''),
    [pair, change] = useState([60, 67])
  const cues = c.book.cues ?? []
  const frames = s.song.guide?.frames
  const [start, end] = c.range
  const fromSong = useMemo(() => {
    const stable = guideNotes(frames, a)
      .filter((x) => x.t >= start && x.t < end)
      .slice(0, 8)
    return stable.map((x) => x.note).filter((n) => n >= 21 && n <= 108)
  }, [frames, a, start, end])
  const play = (notes: number[], chord = false) => void c.tones(notes, chord).catch(s.error)
  const run = (i: number) => {
    const voice = (n: number) =>
      piano(
        [{ start: 0.14, note: n, end: 2.55, text: 'あ' }],
        '화음 속 ' + noteName(n),
        a,
        'interval-' + pair.slice(0, 2).join('-') + '-' + i,
      )
    const song = voice(pair[i])
    song.backing = voice(pair[1 - i]).guide!.samples
    song.bedName = '상대 성부'
    c.practice(song, 80)
    s.mix.backing = 0.65
    c.start({ ...single, echo: true, replay: true, intent: '화음 속 내 파트' })
  }
  return (
    <Box
      title={ui('나의 음정 기억법')}
      detail={ui(
        '익숙한 선율에서 첫 두 음을 꺼냅니다. 화음 연습에서는 내 음을 먼저 듣고 상대 성부가 울릴 때 그 음을 유지하세요.',
      )}
    >
      <div className="fields">
        {pair.slice(0, 2).map((n, i) => (
          <Num
            key={i}
            value={n}
            title={(i ? ui('둘째 음') + ' ' : ui('첫째 음') + ' ') + noteName(n)}
            min={21}
            max={108}
            set={(v) => change(i ? [pair[0], v] : [v, pair[1]])}
          />
        ))}
      </div>
      <p>
        {pair.map(noteName).join('　')}　·　{pair[1] - pair[0]}
        {ui('반음')}
      </p>
      <div className="tools">
        <Command symbol="play" label={ui('선율 듣기')} onClick={() => play(pair)} />
        <button onClick={() => play(pair.slice(0, 2), true)}>{ui('두 음 함께')}</button>
        {[0, 1].map((i) => (
          <button key={i} onClick={() => run(i)}>
            {noteName(pair[i])} {ui('성부 부르기')}
          </button>
        ))}
      </div>
      <details>
        <summary>
          {ui('곡으로 간격 기억하기 ·')} {examples.length + cues.length}
          {ui('개')}
        </summary>
        <Field title={ui('곡과 떠올릴 대목')} value={title} set={set} />
        <div className="tools">
          <button
            disabled={fromSong.length < 2}
            onClick={() => {
              change(fromSong)
              set(s.song.name)
            }}
          >
            {ui('현재 구간의 가이드 가져오기')}
          </button>
          <Command
            symbol="save"
            label={ui('기억 목록에 저장')}
            disabled={!title.trim()}
            onClick={() => {
              if (c.update({ cues: [{ name: title, notes: pair }, ...cues] })) set('')
            }}
          />
        </div>
        {[...cues, ...examples].map((v, i) => (
          <div className="coach-item" key={i}>
            <button
              onClick={() => {
                change(v.notes)
                play(v.notes)
              }}
            >
              {i < cues.length ? v.name : term(v.name)}　{v.notes[1] - v.notes[0]}
              {ui('반음')}
            </button>
            {i < cues.length && (
              <Command
                symbol="delete"
                label={ui('기억 삭제')}
                onClick={() => c.update({ cues: cues.filter((t) => t !== v) })}
              />
            )}
          </div>
        ))}
      </details>
    </Box>
  )
}
