import { degreeName } from './tools/music.ts'
import { ui, format } from '../i18n/index.ts'
import { useCallback, useMemo, useState } from 'react'
import { clamp, midi, seconds } from '../audio/core.ts'
import {
  levels,
  meters,
  signatures,
  minors,
  voices,
  starter,
  buildSight,
  unseenPrompt,
  sightId,
  readingIndex,
  type Prompt,
} from './sight.ts'
import { keyLabel, keys } from './keys.ts'
import { clock, renderScore } from './score.ts'
import { Paper } from './ScoreEditor.tsx'
import { single } from './session.ts'
import { Box, Num, Pick, type Props } from './fields.tsx'
export function Sight({ s }: Props) {
  const c = s.coach
  const [p, options] = useState<Prompt>(
    () => c.book.sight ?? { ...starter, seed: Math.floor(Math.random() * 999999) + 1 },
  )
  const [heard, setHeard] = useState('')
  const edit = (v: Partial<Prompt>) => {
    select(0)
    options({ ...p, ...v })
  }
  const [cursor, select] = useState(0)
  const sheet = useMemo(() => {
    try {
      return buildSight(p)
    } catch {
      return undefined
    }
  }, [p])
  const start = (test: boolean, fresh = false) => {
    if (!sheet) return
    try {
      const generated = fresh
        ? unseenPrompt(p, new Set(c.records.map((r) => r.source ?? '')))
        : { sheet, prompt: p }
      const song = renderScore(generated.sheet, s.prefs.a4)
      song.uid = sightId(generated.prompt)
      if (!c.update({ sight: generated.prompt, liveView: '악보' })) return
      c.draft = generated.sheet
      c.practice(song, generated.prompt.bpm)
      if (test)
        c.start({
          ...single,
          stage: '시창',
          role: '실전',
          aid: fresh ? '시창 · 새 악보' : heard === song.uid ? '시창 · 첫 음 듣기' : '시창 · 악보 미리 보기',
        })
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <Box
      title={ui('초견 시창')}
      detail={ui(
        '성부는 시작 범위의 예시입니다. 준비 박 뒤 악보만 보고 부른 다음 음정, 진입, 길이를 확인하세요.',
      )}
    >
      <div className="fields">
        <Pick
          title={ui('시창 성부')}
          value={p.voice}
          items={[...Object.keys(voices), '내 음역']}
          set={(voice) => edit({ voice, bounds: voices[voice] ?? c.book.comfort ?? p.bounds })}
        />
        {p.bounds.map((v, i) => (
          <Num
            key={i}
            title={(i ? ui('시창 최고음') + ' ' : ui('시창 최저음') + ' ') + keyLabel(v, c.naming)}
            value={v}
            min={i ? p.bounds[0] + 1 : 21}
            max={i ? 108 : p.bounds[1] - 1}
            set={(n) => edit({ voice: '내 음역', bounds: i ? [p.bounds[0], n] : [n, p.bounds[1]] })}
          />
        ))}
        <Pick
          title={ui('시창 난도')}
          items={levels}
          value={levels[p.level]}
          set={(v) => edit({ level: levels.indexOf(v) })}
        />
        <Pick
          title={ui('시창 조표')}
          items={[...signatures, ...minors]}
          value={p.tonality}
          set={(tonality) => edit({ tonality })}
        />
        <Pick title={ui('시창 박자표')} items={meters} value={p.meter} set={(meter) => edit({ meter })} />
        <Num title={ui('시창 마디 수')} value={p.bars} min={1} max={32} set={(bars) => edit({ bars })} />
        <Num title={ui('시창 BPM')} value={p.bpm} min={40} max={220} set={(bpm) => edit({ bpm })} />
        <Num
          title={ui('문제 번호')}
          value={p.seed}
          min={1}
          max={999999}
          set={(seed) => {
            select(0)
            edit({ seed })
          }}
        />
      </div>
      {sheet ? (
        <>
          <Paper sheet={sheet} cursor={cursor} select={select} bars={2} />
          <small>
            {format('{}음 · {}마디 · 첫 음', sheet.parts[0].notes.length, p.bars)}{' '}
            {keyLabel(sheet.parts[0].notes[0].note, c.naming)}{' '}
            {ui('· 연습에서만 가이드를 들을 수 있습니다. 다른 악보로 시작하면 준비 박에 처음 공개합니다.')}
          </small>
        </>
      ) : (
        <p role="alert">{ui('선택한 조의 으뜸음이 포함되도록 음역을 넓히세요.')}</p>
      )}
      <div className="tools">
        <button
          onClick={() => {
            select(0)
            edit({ seed: (p.seed % 999999) + 1 })
          }}
        >
          {ui('같은 난도로 새 문제')}
        </button>
        {sheet && (
          <>
            <button
              onClick={() =>
                void c
                  .tones([sheet.parts[0].notes[0].note])
                  .then(() => setHeard(sightId(p)))
                  .catch(s.error)
              }
            >
              {ui('첫 음만 듣기')}
            </button>
            <button onClick={() => start(false)}>{ui('시창 연습 열기')}</button>
            <button onClick={() => start(true)}>{ui('초견 녹음 시작')}</button>
            <button className="primary" onClick={() => start(true, true)}>
              {ui('다른 악보로 바로 시창')}
            </button>
          </>
        )}
      </div>
    </Box>
  )
}
export function Reading({
  s,
  blind = false,
  time,
  jump,
}: Props & { blind?: boolean; time?: number; jump?: (t: number) => void }) {
  const src = s.song.sheet,
    transpose = s.coach.key,
    tempo = s.coach.tempo
  const sheet = useMemo(() => {
    if (!src || !transpose) return src
    const fifths = ((7 * transpose + (src.fifths ?? 0) + 126) % 12) - 6
    return {
      ...src,
      fifths,
      parts: src.parts.map((p) => ({
        ...p,
        notes: p.notes.map((n) => ({
          ...n,
          note: clamp(n.note + transpose, 0, 127),
          grace: n.grace?.map((v) => clamp(v + transpose, 0, 127)),
        })),
      })),
    }
  }, [src, transpose])
  const notes = useMemo(() => {
    if (!sheet) return []
    const sec = clock(sheet.tempo)
    return sheet.parts[sheet.selected].notes.map((n) => ({
      ...n,
      from: sec(n.start) / tempo,
      to: sec(n.end) / tempo,
    }))
  }, [sheet, tempo])
  const select = useCallback(
    (i: number) => {
      if (!s.liveOn && !blind && notes[i]) {
        if (jump) jump(notes[i].from)
        else s.seek(notes[i].from)
      }
    },
    [s, notes, blind, jump],
  )
  const barAt = useMemo(() => {
    if (!sheet) return () => 1
    const sec = clock(sheet.tempo)
    const times = sheet.tempo.map((mark) => sec(mark.at) / tempo)
    return (t: number) => {
      let lo = 0,
        hi = times.length
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1
        if (times[mid] <= t) lo = mid
        else hi = mid
      }
      const mark = sheet.tempo[lo]
      const beat = mark.at + ((t - times[lo]) * tempo * mark.bpm) / 60
      return 1 + Math.floor(Math.max(0, (beat * sheet.meter[1]) / (sheet.meter[0] * 4) + 1e-8))
    }
  }, [sheet, tempo])
  if (!sheet || !notes.length) return null
  const at = time ?? s.time
  const { cursor: lo, active, next: index } = readingIndex(notes, at, !!s.countIn)
  const n = notes[lo],
    next = notes[index]
  const bar = barAt(at)
  const describe = (v: typeof n) =>
    !blind && v && s.coach.book.solfege
      ? degreeName(v.note, s.coach.book.tonic ?? 60, s.coach.book.solfege)
      : v?.text || (!blind && v ? keyLabel(v.note, s.coach.naming) : '')
  return (
    <div className="live-reading" aria-label={ui('진행 악보')} data-note={lo} data-active={active}>
      <div className="paper-meta">
        <span>
          {sheet.meter.join('/')}　{format('{}마디', bar)}
        </span>
        <span>
          {active ? describe(n) : s.countIn ? ui('준비') : ui('쉼')}　
          {next && describe(next) && '→ ' + describe(next)}
        </span>
        <span>{seconds(at, true)}</span>
      </div>
      <Paper sheet={sheet} cursor={lo} active={active} select={select} bars={2} />
    </div>
  )
}
export function KeyMonitor({ s }: Props) {
  const a4 = s.prefs.a4,
    live = s.student,
    guide = s.guide
  const n = live?.hz ? Math.round(midi(live.hz, a4)) : 0,
    t = guide?.hz ? Math.round(midi(guide.hz, a4)) : 0
  const from = clamp(Math.floor((t || n || 60) / 12) * 12 - 12, 24, 84)
  const window = keys.filter((x) => x.n >= from && x.n < from + 24)
  const xy = (note: number) => {
    const k = note % 12
    return 52 - (Math.floor(note / 12) * 7 + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][k] - (from / 12) * 7) * 3.8
  }
  return (
    <svg
      className="keyboard-monitor"
      viewBox="0 0 350 98"
      aria-label={
        ui('건반과 오선 ·') +
        ' ' +
        (s.demo ? ui('예시') : ui('입력')) +
        ' ' +
        keyLabel(n || NaN, s.coach.naming) +
        ' ' +
        ui('· 목표') +
        ' ' +
        keyLabel(t || NaN, s.coach.naming)
      }
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} stroke="#78868a" d={'M0 ' + (12 + 7.6 * i) + 'H350'} />
      ))}
      {[t, n].map(
        (pitch, i) =>
          pitch >= from &&
          pitch < from + 24 && (
            <g
              key={i}
              fill={i ? '#bfff78' : '#bbbaff'}
              transform={'translate(' + (i ? 221 : 125) + ' ' + xy(pitch) + ')'}
            >
              <ellipse rx={6} ry={4} transform="rotate(-20)" />
              <text fontSize={11} x="9" y="3" stroke="#14191c" strokeWidth="3" paintOrder="stroke">
                {keyLabel(pitch, s.coach.naming)}
              </text>
            </g>
          ),
      )}
      {window
        .sort((a, b) => +a.black - +b.black)
        .map((k) => (
          <rect
            key={k.n}
            x={(k.left - keys[from - 21].left) * 25}
            width={k.black ? 16 : 24}
            y={57}
            height={k.black ? 24 : 40}
            fill={k.n === n ? '#bfff78' : k.n === t ? '#abaaff' : k.black ? '#11171e' : '#ebefed'}
          />
        ))}
    </svg>
  )
}
