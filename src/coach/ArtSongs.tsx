import { ui, format, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { BookOpen, Pause, Play } from 'lucide-react'
import { Box, Pick, Check, type Props } from './fields.tsx'
import { Notebook, Source } from './Study.tsx'
import { poems, opening } from './poems.ts'
import { renderScore, xmlSheet } from './score.ts'
import { compressed } from './notation.tsx'
import { analyze, mono } from '../audio/io.ts'
import { SR, noteName } from '../audio/core.ts'

export function ArtSongs({ s }: Props) {
  const [n, pick] = useState(0)
  const piece = poems[n]
  return (
    <Box collapsible={false} title={ui('가곡의 말과 노래')}>
      <Pick
        title={ui('시와 가곡')}
        items={poems.map((p) => p.name)}
        value={piece.name}
        set={(v) => pick(poems.findIndex((p) => p.name === v))}
      />
      <Phrase key={piece.id} n={n} s={s} />
    </Box>
  )
}

function Phrase({ s, n }: Props & { n: number }) {
  const p = poems[n],
    c = s.coach
  const [slow, adjust] = useState(false),
    [cycle, repeat] = useState(false)
  const [current, hear] = useState(-1),
    [time, elapsed] = useState(0)
  const players = useRef<(HTMLAudioElement | null)[]>([])
  const queue = useRef<number[]>([]),
    run = useRef(0)
  const sources = ['/lessons/' + p.id + '-read.wav', '/lessons/' + p.id + '-sing.wav']
  const labels = ['낭독', '성악 연주']
  function stop() {
    run.current++
    queue.current = []
    for (const a of players.current) a?.pause()
    hear(-1)
    elapsed(0)
  }
  useEffect(() => {
    const nodes = players.current.slice()
    return () => {
      run.current++
      nodes.forEach((a) => a?.pause())
    }
  }, [])
  function play(order: number[]) {
    stop()
    c.stopTone?.()
    const k = order[0],
      a = players.current[k]
    if (!a) return
    queue.current = order
    const id = run.current
    a.currentTime = 0
    a.playbackRate = slow ? 0.72 : 1
    a.preservesPitch = true
    hear(k)
    void a.play().catch(() => {
      if (run.current === id) {
        stop()
        s.notify('다시 재생하거나 다운로드한 앱에서 열어 주세요.')
      }
    })
  }
  async function score(full: boolean) {
    stop()
    await s.task(async (signal) => {
      const r = await fetch('/lessons/' + p.work + '.mxl', { signal })
      if (!r.ok) throw Error('악보를 열 수 없습니다.')
      const sheet = xmlSheet(await compressed(await r.blob()), p.name, 100)
      signal.throwIfAborted()
      if (full) {
        c.draft = sheet
        c.focusDraft = true
        c.show('훈련')
        return
      }
      const line = opening(sheet, p.length)
      if (line.parts[0].notes.some((q, i) => q.note !== p.midi[i]))
        throw Error('성악부와 음절의 순서를 확인하세요.')
      const song = renderScore(line, s.prefs.a4)
      song.uid = 'art-song-' + p.id
      song.lyrics = {
        language: 'multi',
        cues: song.lyrics!.cues.map((q, i) => ({
          ...q,
          original: q.text,
          ipa: p.sung[i],
          meaning: p.groups[i],
          diction: p.tip,
        })),
      }
      c.practice(song, line.tempo[0].bpm)
      s.goal = p.tip
      s.open(null)
    }, '가곡 악보 열기')
  }
  async function reading() {
    stop()
    await s.task(async (signal) => {
      const res = await fetch(sources[0], { signal })
      if (!res.ok) throw Error('낭독을 열 수 없습니다.')
      const wav = await mono(await res.arrayBuffer(), signal)
      const info = await analyze(wav, undefined, 'student', -65, signal, s.progress, s.notify)
      signal.throwIfAborted()
      c.practice(
        {
          uid: 'art-reading-' + p.id,
          name: p.name + ' · 낭독',
          kind: '낭독',
          duration: info.guide.length / SR,
          guide: { samples: info.guide, frames: info.frames, start: 0 },
          lyrics: {
            language: 'multi',
            cues: [{ t: 0, original: p.text, text: p.text, ipa: p.ipa, meaning: p.meaning, diction: p.tip }],
          },
        },
        s.prefs.bpm,
      )
      s.goal = p.tip
      s.open(null)
    }, '낭독의 높낮이 분석')
  }
  return (
    <div className="study-desk art-phrase">
      <small>
        {p.author}
        {'　'}
        {ui('/　첫 구절')}
      </small>
      <div lang={p.locale}>
        <strong>{p.text}</strong>
        <span>/{p.ipa}/</span>
      </div>
      <p>{term(p.meaning)}</p>
      <div className="art-compare">
        {sources.map((src, k) => (
          <div key={src}>
            <audio
              ref={(v) => {
                players.current[k] = v
              }}
              src={src}
              aria-label={p.name + ' ' + term(labels[k])}
              preload="metadata"
              onPlay={(e) => {
                for (const other of e.currentTarget
                  .closest('dialog')
                  ?.querySelectorAll<HTMLMediaElement>('video,audio') ?? [])
                  if (other !== e.currentTarget) other.pause()
              }}
              onTimeUpdate={(e) => {
                if (current === k) elapsed(e.currentTarget.currentTime / (e.currentTarget.duration || 1))
              }}
              onEnded={() => {
                if (queue.current[0] !== k) return
                if (queue.current.length > 1) play(queue.current.slice(1))
                else if (cycle) play([0, 1])
                else stop()
              }}
            />
            <button aria-pressed={current === k} onClick={() => (current === k ? stop() : play([k]))}>
              {current === k ? <Pause /> : <Play />}
              <b>{term(labels[k])}</b>
              <small>{k === 0 ? p.reader : p.artist}</small>
              <i style={{ width: (current === k ? time * 100 : 0) + '%' }} />
            </button>
          </div>
        ))}
      </div>
      <div className="tools">
        <button className="primary" onClick={() => (current < 0 ? play([0, 1]) : stop())}>
          {current < 0 ? ui('낭독 다음 연주 듣기') : ui('비교 듣기 멈추기')}
        </button>
        <Check
          title={ui('느리게')}
          value={slow}
          set={(v) => {
            adjust(v)
            const a = players.current[current]
            if (a) a.playbackRate = v ? 0.72 : 1
          }}
        />
        <Check title={ui('둘 다 반복')} value={cycle} set={repeat} />
      </div>
      <p>{term(p.tip)}</p>
      <small>{ui('악보의 음절을 누르면 그 음을 들을 수 있습니다. IPA는 발음 예시입니다.')}</small>
      <div lang={p.locale} className="art-phones">
        {p.sung.map((q, i) => (
          <button
            key={i}
            aria-label={format('{} 듣기', p.lyrics[i] + ' · ' + noteName(p.midi[i]))}
            onClick={() => {
              stop()
              void c.tones([p.midi[i]]).catch(s.error)
            }}
          >
            <b>{p.lyrics[i]}</b>
            <span>{term(q)}</span>
          </button>
        ))}
      </div>
      <div className="tools">
        <button onClick={reading}>{ui('낭독으로 연습')}</button>
        <button className="primary" onClick={() => score(false)}>
          {ui('첫 구절과 반주 열기')}
        </button>
        <button onClick={() => score(true)}>
          <BookOpen />
          {ui('전체 악보 편집')}
        </button>
      </div>
      <small>
        {ui('OpenScore · 악보 음높이로 합성한 가이드와 반주입니다. 실제 연주와 조·속도가 다를 수 있습니다.')}
      </small>
      <Notebook s={s} id={p.id} />
      <Source id={p.video} label={term(p.coach)} />
      <small>{ui('온라인 · YouTube 원문입니다. 내장된 낭독·연주와는 별개의 교육 자료입니다.')}</small>
      <details>
        <summary>{ui('녹음과 악보 출처')}</summary>
        <p>
          {n === 0
            ? ui('Gesine, LibriVox · 2007 / Ernestine Schumann-Heink, Victor · 1913, 공개 도메인')
            : ui(
                'Laura Dussard · 녹음과 믹싱 Matthieu Van Dyck · Compagnie Artaban, Thalie Envolée, CC BY-SA 4.0 / Xiaobo Su와 Giorgi Latsabidze, Michaellugansky, CC BY-SA 3.0',
              )}
        </p>
        <p>
          {ui(
            'Wikimedia Commons의 원본에서 한 구절을 발췌하고 크기와 형식을 조정했습니다. 각 녹음은 원본과 같은 조건으로 제공합니다. 악보는 OpenScore Lieder',
          )}{' '}
          {p.work} {ui('· CC0입니다. 자세한 출처는 앱의 THIRD-PARTY.txt에 있습니다.')}
        </p>
      </details>
    </div>
  )
}
