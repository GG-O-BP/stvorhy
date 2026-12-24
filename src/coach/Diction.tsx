import { ui, term } from '../i18n/index.ts'
import { WorkshopFilm } from './WorkshopFilm.tsx'
import { ClipPlayer } from '../ClipPlayer.tsx'
import { useEffect, useRef, useState } from 'react'
import recordings from './readings.json' with { type: 'json' }
import { pronunciation } from './pronounce.ts'
import { Box, Pick, type Props } from './fields.tsx'
import { analyze, mono } from '../audio/io.ts'
import { SR, type Song } from '../audio/core.ts'
import { readAsset, putAsset } from '../history.ts'
import { single } from './session.ts'

export function Diction({ s }: Props) {
  const c = s.coach,
    b = c.book,
    profile = c.profile,
    source = s.song.uid!
  const [id, choose] = useState('ja_jp')
  const [mode, set] = useState('보통 낭독')
  const sample = recordings.find((r) => r.id === id)!
  const [lang, ipa, text, meaning, diction] = pronunciation[id]
  const [local, url] = useState(''),
    [slow, adjust] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, show] = useState(false)
  const files = b.readings ?? []
  const own = files.filter((r) => r.source === source)
  const [ref, select] = useState('')
  const item = own.find((r) => r.id === ref)
  const path = item ? local : '/readings/' + sample.id + '.wav'
  useEffect(() => {
    let alive = true,
      src = ''
    url('')
    adjust(false)
    show(false)
    if (item)
      void readAsset<Blob>(profile, item.id)
        .then((blob) => {
          if (alive && blob) {
            src = URL.createObjectURL(blob)
            url(src)
          }
        })
        .catch(s.error)
    return () => {
      alive = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [item, id, profile])
  const attach = async (f: File) => {
    if (!f.type.startsWith('audio/') || f.size > 32000000) throw Error('32MB 이하의 낭독 오디오를 고르세요.')
    const key = crypto.randomUUID()
    await putAsset(profile, key, f)
    if (
      profile !== c.profile ||
      !c.update({ readings: [...(c.book.readings ?? []), { source, id: key, name: f.name, mode }] })
    ) {
      await putAsset(profile, key, null)
      return
    }
    select(key)
  }
  const apply = async (echo: boolean) => {
    audio.current?.pause()
    let song: Song | undefined
    await s.task(async (signal) => {
      const res = await fetch(path, { signal })
      if (!res.ok) throw Error('낭독 예시를 열 수 없습니다.')
      const wav = await mono(await res.arrayBuffer(), signal)
      const info = await analyze(wav, undefined, 'student', -65, signal, s.progress, s.notify)
      signal.throwIfAborted()
      song = {
        uid: item ? 'reading-' + item.id : 'fleurs-' + id,
        name: item ? item.mode + ' · ' + item.name : lang + ' · 낭독',
        kind: '낭독',
        duration: info.guide.length / SR,
        guide: { samples: info.guide, frames: info.frames, start: 0 },
        lyrics: item
          ? undefined
          : {
              language: id === 'ja_jp' ? 'ja' : 'multi',
              cues: [
                {
                  t: 0,
                  original: sample.original,
                  ipa,
                  text,
                  meaning,
                  diction,
                  kana:
                    id === 'ja_jp'
                      ? 'きょうみをそそられるむらをさんじゅっぷんほどさんさくするのはかちがあります'
                      : undefined,
                },
              ],
            },
      }
      c.practice(song, s.prefs.bpm)
    }, '낭독의 높낮이 분석')
    if (song && song === s.song && echo) c.start({ ...single, echo: true, replay: true, intent: '낭독 재현' })
  }
  return (
    <Box
      title={ui('원문과 낭독')}
      detail={ui(
        '내장 예시는 원어민의 일반 낭독입니다. IPA와 한글은 대략적인 발음을 안내하며 강사와 조정할 수 있습니다.',
      )}
    >
      <Pick
        title={ui('낭독 언어')}
        items={recordings.filter((x) => x.id !== 'ko_kr').map((r) => pronunciation[r.id][0])}
        value={lang}
        set={(v) => {
          select('')
          choose(recordings.find((r) => pronunciation[r.id][0] === v)!.id)
        }}
      />
      {own.length > 0 && (
        <label>
          {ui('비교할 낭독')}
          <select aria-label={ui('비교할 낭독')} value={ref} onChange={(e) => select(e.target.value)}>
            <option value="">
              {ui('내장 예시 ·')} {term(lang)}
            </option>
            {own.map((r) => (
              <option key={r.id} value={r.id}>
                {term(r.mode)} · {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {item ? (
        <>
          <p>
            {item.name} · {term(item.mode)}
          </p>
          {s.song.lyrics?.cues.map((x, i) => (
            <p key={i}>
              {x.original || x.text}　{x.ipa}　{x.meaning}
            </p>
          ))}
        </>
      ) : (
        <div className="reading-text">
          <strong>{sample.original}</strong>
          <p lang={id.split('_')[0]}>/{ipa}/</p>
          <p lang="ko">{text}</p>
          <p>{term(meaning)}</p>
          <small>{term(diction)}</small>
        </div>
      )}
      <ClipPlayer key={path} player={audio} url={path} playing={show} label={ui('낭독')} />
      <div className="tools">
        {[1, 0.68].map((v) => (
          <button
            key={v}
            disabled={!path}
            aria-pressed={playing && slow === (v !== 1)}
            onClick={() => {
              const el = audio.current!
              el.currentTime = 0
              el.preservesPitch = true
              el.playbackRate = v
              adjust(v !== 1)
              void el.play().catch(s.error)
            }}
          >
            {v === 1 ? ui('원속도 낭독') : ui('느린 재생 · 0.68×')}
          </button>
        ))}
        <button disabled={!path} onClick={() => apply(false)}>
          {ui('낭독 열기')}
        </button>
        <button disabled={!path} onClick={() => apply(true)}>
          {ui('듣고 낭독 녹음')}
        </button>
      </div>
      {!item && (
        <small>
          Google FLEURS · CC BY 4.0 · {sample.source}
          {'　'}
          {ui('/　IPA와 번역 추가')}
        </small>
      )}
      <WorkshopFilm diction />
      <details>
        <summary>{ui('이 곡에 강사 낭독 연결')}</summary>
        <Pick
          title={ui('직접 읽은 방식')}
          items={['보통 낭독', '천천히 또박또박', '리듬 낭독']}
          value={mode}
          set={set}
        />
        <label className="file">
          {ui('낭독 음원 추가')}
          <input
            type="file"
            accept="audio/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void attach(f).catch(s.error)
            }}
          />
        </label>
        {item && (
          <button
            onClick={() => {
              if (c.update({ readings: files.filter((x) => x.id !== item.id) })) {
                select('')
                void putAsset(profile, item.id, null).catch(s.error)
              }
            }}
          >
            {ui('이 낭독 삭제')}
          </button>
        )}
      </details>
    </Box>
  )
}
