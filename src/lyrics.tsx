import { ui, term, format } from './i18n/index.ts'
import { useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Plus, Captions, Pencil, Repeat2 } from 'lucide-react'
import { seconds, SR, step, type LyricLanguage } from './audio/core.ts'
import type { Studio } from './studio.ts'

import { currentCue, guideNotes } from './phrase'

const languages = { ja: '일본어', ko: '한국어', multi: '다국어' } as const
export function LyricLanguagePicker({
  language,
  select,
}: {
  language: LyricLanguage
  select: (value: LyricLanguage) => void
}) {
  return (
    <div className="lyric-picker" role="group" aria-label={ui('가이드 언어')}>
      <div className="tabs">
        {(Object.keys(languages) as LyricLanguage[]).map((key) => (
          <button key={key} aria-pressed={language === key} onClick={() => select(key)}>
            {term(languages[key])}
          </button>
        ))}
      </div>
      <p>
        {language === 'ko'
          ? ui('한국어 가사를 받아씁니다.')
          : language === 'ja'
            ? ui('RomajiASR로 일본어 발음을 한글로 적고 ZIPA로 시작 시각을 맞춥니다.')
            : ui('영어나 여러 언어가 섞인 곡의 발음을 한글로 적습니다. (love → 러브)')}{' '}
        {ui('기기에서 추정한 발음과 시점은 나중에 수정할 수 있습니다.')}
      </p>
    </div>
  )
}

function CueTime({ s }: { s: Studio }) {
  const time = useSyncExternalStore(s.subscribe, () => s.time)
  return seconds(time, true)
}
export function Lyrics({ s }: { s: Studio }) {
  const lyrics = s.song.lyrics
  const [language, select] = useState(lyrics?.language ?? 'ja')
  const [rows, setRows] = useState(
    () => lyrics?.cues.map((cue) => ({ ...cue, time: cue.t.toFixed(2) })) ?? [],
  )
  const [replace, confirm] = useState(false)
  const size = 6
  const [page, move] = useState(() => {
    const next = rows.findIndex((r) => +r.time > s.time)
    return Math.floor(Math.max(0, (next < 0 ? rows.length : next) - 1) / size)
  })
  const offset = page * size
  const duration = s.song.guide!.samples.length / SR
  function apply() {
    const cues = rows
      .filter((r) => r.text.trim())
      .map(({ time, ...cue }) => ({ ...cue, t: Number(time), text: cue.text.trim() }))
      .sort((a, b) => a.t - b.t)
    if (
      rows.some((r) => r.text.trim() && !r.time) ||
      cues.some(
        (cue, i) => !Number.isFinite(cue.t) || cue.t < 0 || cue.t >= duration || cues[i - 1]?.t === cue.t,
      )
    )
      return s.notify('가이드 길이 안에서 시작 시간을 서로 다르게 입력하세요.')
    void s.updateLyrics(cues.length ? { language: lyrics?.language ?? language, cues } : undefined)
  }
  function add() {
    const time = Math.min(s.time, Math.max(0, duration - 0.01)).toFixed(2)
    const index = rows.findIndex((r) => +r.time >= +time)
    if (index >= 0 && +rows[index].time === +time) {
      move(Math.floor(index / size))
      return s.notify('이 시점의 발음이 이미 있습니다.')
    }
    const copy = [...rows],
      position = index === -1 ? rows.length : index
    copy.splice(position, 0, { time, t: +time, text: '' })
    setRows(copy)
    move(Math.floor(position / size))
  }
  return (
    <>
      <LyricLanguagePicker
        language={language}
        select={(value) => {
          select(value)
          confirm(false)
        }}
      />
      <button
        className={lyrics ? 'plain' : 'primary full'}
        onClick={() => {
          if (rows.length && !replace) confirm(true)
          else void s.transcribe(language)
        }}
      >
        {replace ? ui('기존 발음을 교체하고 분석') : lyrics ? ui('다시 분석') : ui('한글 발음 분석')}
      </button>
      <div className="row spread">
        <h3>{ui('발음 편집')}</h3>
        <button className="mini" onClick={add}>
          <Plus />
          <CueTime s={s} />
          {ui('에 추가')}
        </button>
      </div>
      {rows.length > 0 && (
        <>
          <small>{ui('시작 시간(초)과 발음을 수정하세요. 발음을 비우면 삭제됩니다.')}</small>
          <div className="cue-list">
            {rows.slice(offset, offset + size).map((row, i) => {
              const index = offset + i
              function update(change: Partial<typeof row>) {
                const copy = [...rows]
                copy[index] = { ...row, ...change }
                setRows(copy)
                confirm(false)
              }
              return (
                <div className="row" key={index}>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={duration}
                    aria-label={format('{}번 시작 시간(초)', index + 1)}
                    value={row.time}
                    onChange={(e) => update({ time: e.target.value })}
                  />
                  <input
                    aria-label={format('{}번 발음', index + 1)}
                    maxLength={10}
                    value={row.text}
                    placeholder={ui('한글 발음')}
                    onChange={(e) => update({ text: e.target.value })}
                  />
                </div>
              )
            })}
          </div>
          <div className="row spread">
            <button className="mini" disabled={!page} onClick={() => move(page - 1)}>
              <ChevronLeft />
              {ui('이전')}
            </button>
            <small>
              {page + 1} / {Math.ceil(rows.length / size)}
            </small>
            <button className="mini" disabled={offset + size >= rows.length} onClick={() => move(page + 1)}>
              {ui('다음')}
              <ChevronRight />
            </button>
          </div>
          <button className="primary full" onClick={apply}>
            {ui('발음 적용')}
          </button>
        </>
      )}
    </>
  )
}

export function LyricBar({ s }: { s: Studio }) {
  const cues = s.song.lyrics?.cues
  const words = cues && s.showLyrics
  const frames = words ? undefined : s.song.guide?.frames
  const notes = useMemo(() => (frames ? guideNotes(frames, s.prefs.a4) : []), [frames, s.prefs.a4])
  if (!s.song.guide) return null
  const items = words ? cues : notes
  const index = currentCue(items, s.time)
  const cue = items[index]
  const end = cue
    ? Math.min(
        s.duration,
        words ? Math.min(items[index + 1]?.t ?? s.duration, cue.t + 0.85) : notes[index].end + step / 2,
      )
    : 0
  const active = cue && s.time < end
  const center = active ? index : Math.min(index + 1, items.length - 1)
  const editable = cues || ['내 파일', 'YouTube'].includes(s.song.kind)
  const busy = s.liveOn || s.waiting
  const repeat = () => {
    if (!cue) return
    const stop = words ? Math.min(items[index + 1]?.t ?? s.duration, cue.t + 2) : end
    s.setLoop([cue.t, Math.min(s.duration, Math.max(stop, cue.t + 0.25))])
  }
  return (
    <div className="cue-strip">
      {!words && items.length > 0 && (
        <div className="note-sequence" role="group" aria-label={ui('가이드 음 진행')}>
          {items.slice(Math.max(0, center - 3), center + 4).map((item, i) => {
            const pos = Math.max(0, center - 3) + i
            return (
              <button
                type="button"
                key={item.t}
                data-offset={pos - center}
                disabled={busy}
                aria-current={active && pos === index ? 'true' : undefined}
                title={item.text + ' · ' + seconds(item.t, true) + ' ' + ui('이동')}
                style={
                  {
                    gridColumn: pos - center + 4,
                    '--progress': active && pos === index ? (s.time - cue.t) / (end - cue.t) : 0,
                  } as CSSProperties
                }
                onClick={() => s.seek(item.t)}
              >
                {item.text}
              </button>
            )
          })}
        </div>
      )}
      <div className="lyric-bar row">
        {cues && (
          <button
            aria-pressed={s.showLyrics}
            onClick={() => {
              s.showLyrics = !s.showLyrics
              s.emit()
            }}
          >
            <Captions />
            {ui('발음')}
          </button>
        )}
        {!!items.length && (
          <button onClick={repeat} disabled={busy || !active || s.duration - cue.t < 0.21}>
            <Repeat2 />
            {words ? ui('이 음절 반복') : ui('이 음 반복')}
          </button>
        )}
        {editable && (
          <button
            className="edit-lyrics"
            disabled={busy}
            onClick={() => {
              s.stop()
              s.open('lyrics')
            }}
          >
            {cues ? (
              <>
                <Pencil />
                {ui('발음 편집')}
              </>
            ) : (
              <>
                <Captions />
                {ui('한글 발음 추가')}
              </>
            )}
          </button>
        )}
      </div>
    </div>
  )
}
