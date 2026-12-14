import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Captions, Pencil } from 'lucide-react'
import { seconds, SR, at, clamp, type Cue, type LyricLanguage } from './audio/core.ts'
import type { Studio } from './studio.ts'

const languages = { ja: '일본어', ko: '한국어', multi: '다국어' } as const
export function LyricLanguagePicker({
  language,
  select,
}: {
  language: LyricLanguage
  select: (value: LyricLanguage) => void
}) {
  return (
    <div className="lyric-picker" role="group" aria-label="가이드 언어">
      <div className="tabs">
        {(Object.keys(languages) as LyricLanguage[]).map((key) => (
          <button key={key} aria-pressed={language === key} onClick={() => select(key)}>
            {languages[key]}
          </button>
        ))}
      </div>
      <p>
        {language === 'ko'
          ? '한국어 가사를 받아씁니다.'
          : language === 'ja'
            ? '일본어 발음을 한글로 적습니다. (ありがとう → 아리가토)'
            : '영어나 여러 언어가 섞인 곡의 발음을 한글로 적습니다. (love → 러브)'}{' '}
        기기에서 추정한 발음과 시점은 나중에 수정할 수 있습니다.
      </p>
    </div>
  )
}

export function Lyrics({ s }: { s: Studio }) {
  const lyrics = s.song.lyrics
  const [language, select] = useState(lyrics?.language ?? 'ja')
  const [rows, setRows] = useState(
    () => lyrics?.cues.map((cue) => ({ time: cue.t.toFixed(2), text: cue.text })) ?? [],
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
      .map((r) => ({ t: Number(r.time), text: r.text.trim() }))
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
    copy.splice(position, 0, { time, text: '' })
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
        {replace ? '기존 발음을 교체하고 분석' : lyrics ? '다시 분석' : '한글 발음 분석'}
      </button>
      <div className="row spread">
        <h3>발음 편집</h3>
        <button className="mini" onClick={add}>
          <Plus />
          {seconds(s.time, true)}에 추가
        </button>
      </div>
      {rows.length > 0 && (
        <>
          <small>시작 시간(초)과 발음을 수정하세요. 발음을 비우면 삭제됩니다.</small>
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
                    aria-label={`${index + 1}번 시작 시간(초)`}
                    value={row.time}
                    onChange={(e) => update({ time: e.target.value })}
                  />
                  <input
                    aria-label={`${index + 1}번 발음`}
                    maxLength={10}
                    value={row.text}
                    placeholder="한글 발음"
                    onChange={(e) => update({ text: e.target.value })}
                  />
                </div>
              )
            })}
          </div>
          <div className="row spread">
            <button className="mini" disabled={!page} onClick={() => move(page - 1)}>
              <ChevronLeft />
              이전
            </button>
            <small>
              {page + 1} / {Math.ceil(rows.length / size)}
            </small>
            <button className="mini" disabled={offset + size >= rows.length} onClick={() => move(page + 1)}>
              다음
              <ChevronRight />
            </button>
          </div>
          <button className="primary full" onClick={apply}>
            발음 적용
          </button>
        </>
      )}
    </>
  )
}

export function LyricBar({ s }: { s: Studio }) {
  const cues = s.song.lyrics?.cues
  if (!s.song.guide || (!cues && !['내 파일', 'YouTube'].includes(s.song.kind))) return null
  const index = cues ? currentCue(cues, s.time) : -1
  const edit = () => {
    s.stop()
    s.open('lyrics')
  }
  return (
    <div className="lyric-bar row">
      {cues && (
        <>
          <button
            onClick={() => {
              s.showLyrics = !s.showLyrics
              s.emit()
            }}
            aria-pressed={s.showLyrics}
          >
            <Captions />
            발음
          </button>
          {s.showLyrics && (
            <div aria-label="가이드 발음" className="phrase">
              {cues.slice(Math.max(0, index - 4), index + 7).map((cue, i, visible) => (
                <span
                  key={cue.t}
                  aria-current={cues[index] === cue && s.time - cue.t < 0.85}
                  className={i && cue.t - visible[i - 1].t > 0.5 ? 'pause' : ''}
                >
                  {cue.text}
                </span>
              ))}
            </div>
          )}
        </>
      )}
      <button className="edit-lyrics" disabled={s.liveOn || s.waiting} onClick={edit}>
        {cues ? (
          <>
            <Pencil />
            발음 편집
          </>
        ) : (
          <>
            <Captions />
            한글 발음 추가
          </>
        )}
      </button>
    </div>
  )
}

function currentCue(cues: Cue[], time: number) {
  let lo = 0,
    hi = cues.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].t <= time) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function drawLyrics(
  c: CanvasRenderingContext2D,
  s: Studio,
  x: (time: number) => number,
  y: (hz: number) => number,
  top: number,
  bottom: number,
  dark = false,
) {
  const cues = s.song.lyrics?.cues,
    frames = s.song.guide?.frames
  if (!cues || !s.showLyrics || !frames) return
  const [start, end] = s.bounds
  const active = currentCue(cues, s.time)
  const left = x(start),
    right = x(end)
  if (right - left < 30) return
  const occupied: { x: number; y: number; half: number }[] = []
  c.save()
  c.font = '700 14px "Pretendard Variable", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  function label(i: number, current: boolean) {
    const { t, text } = cues![i]
    const anchor = t + Math.min(0.08, 0.4 * ((cues![i + 1]?.t ?? end) - t))
    const half = Math.min(c.measureText(text).width / 2 + 3, (right - left) / 2)
    const xx = clamp(x(anchor), left + half, right - half)
    // Consonants can precede the first voiced frame of a syllable.
    let hz = 0
    for (const d of [0, 0.04, -0.04, 0.08, -0.08, 0.12]) {
      hz = at(frames, anchor + d)?.hz ?? 0
      if (hz) break
    }
    let yy = clamp(hz ? y(hz) - 19 : top + 12, top + 12, bottom - 14)
    for (const box of occupied) {
      if (Math.abs(xx - box.x) < half + box.half && Math.abs(yy - box.y) < 20) yy = box.y - 21
    }
    if (yy < top + 10 || occupied.some((b) => Math.abs(xx - b.x) < half + b.half && Math.abs(yy - b.y) < 20))
      return
    occupied.push({ x: xx, y: yy, half })
    if (current) {
      c.beginPath()
      c.roundRect(xx - half, yy - 10, half * 2, 20, 5)
      c.fillStyle = '#6246c4'
      c.fill()
    } else {
      c.strokeStyle = dark ? '#10182c' : 'white'
      c.lineWidth = 4
      c.strokeText(text, xx, yy, half * 2 - 5)
    }
    c.fillStyle = current ? 'white' : dark ? '#efeaff' : '#634abd'
    c.fillText(text, xx, yy, half * 2 - 5)
  }
  const highlight = active >= 0 && s.time - cues[active].t < 0.85 && cues[active].t < end
  if (highlight) label(active, true)
  for (let i = Math.max(0, currentCue(cues, start)); i < cues.length && cues[i].t < end; i++) {
    if (cues[i].t >= start && (!highlight || i !== active)) label(i, false)
  }
  c.restore()
}
