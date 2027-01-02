import { useGuideMemo } from './useGuideMemo.ts'
import { excerpt } from './coach/listening.ts'
import { cueTrace } from './field.ts'
import { ui, term, format } from './i18n/index.ts'
import { useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  Check,
  Play,
  ChevronLeft,
  ChevronRight,
  Plus,
  Captions,
  Pencil,
  Repeat2,
  MessageSquarePlus,
} from 'lucide-react'
import {
  at,
  midi,
  type Frame,
  type Segment,
  keyLabel,
  seconds,
  SR,
  step,
  type LyricLanguage,
} from './audio/core.ts'
import type { Studio } from './studio.ts'

import { rememberMora } from './coach/next/phrasePosition.ts'
import { liveMora, moraLoop } from './audio/kana.ts'
import { tr } from './coach/tools/catalog.ts'
import { markMoment } from './PracticeField.tsx'
import { currentCue, guideNotes } from './phrase'

const languages = { ja: '일본어', multi: '다국어' } as const
export function LyricLanguagePicker({
  remote = false,
  language,
  select,
}: {
  remote?: boolean
  language: LyricLanguage
  select: (value: LyricLanguage) => void
}) {
  return (
    <div className="lyric-picker" role="group" aria-label={ui('가이드 언어')}>
      <div className="tabs">
        {(Object.keys(languages) as (keyof typeof languages)[]).map((key) => (
          <button key={key} aria-pressed={language === key} onClick={() => select(key)}>
            {term(languages[key])}
          </button>
        ))}
      </div>
      <p>
        {language === 'ja'
          ? ui('RomajiASR로 일본어 발음을 한글로 적고 ZIPA로 시작 시각을 맞춥니다.')
          : ui('영어나 여러 언어가 섞인 곡의 발음을 한글로 적습니다. (love → 러브)')}{' '}
        {!remote && ui('기기에서 추정한 발음과 시점은 나중에 수정할 수 있습니다.')}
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
  const [language, select] = useState<LyricLanguage>(lyrics?.language === 'multi' ? 'multi' : 'ja')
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
                copy[index] = {
                  ...row,
                  ...change,
                  ...(change.text != null && change.text !== row.text
                    ? { mora: undefined, kana: undefined, diction: undefined, alignment: undefined }
                    : {}),
                }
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
            <button
              className="mini"
              title={ui('이전')}
              aria-label={ui('이전')}
              disabled={!page}
              onClick={() => move(page - 1)}
            >
              <ChevronLeft />
            </button>
            <small>
              {page + 1} / {Math.ceil(rows.length / size)}
            </small>
            <button
              className="mini"
              title={ui('다음')}
              aria-label={ui('다음')}
              disabled={offset + size >= rows.length}
              onClick={() => move(page + 1)}
            >
              <ChevronRight />
            </button>
          </div>
          <button
            className="primary full"
            aria-label={ui('발음 적용')}
            title={ui('발음 적용')}
            onClick={apply}
          >
            <Check />
          </button>
        </>
      )}
    </>
  )
}

function CuePrint({ s, start, end, words }: { s: Studio; start: number; end: number; words: boolean }) {
  const frames = s.pitchTarget!.frames
  const voice = s.pitchVoice && !s.conditions?.mixed ? s.song.student?.frames : undefined
  const past = s.comparison?.frames
  const show = (words || s.lensOpen) && s.pitchDeviation && !s.conditions?.speech && s.song.kind !== '탄푸라'
  const name = useMemo(() => {
    if (!words) return
    const f = at(frames, start + Math.min(0.08, (end - start) / 2))
    if (f?.hz && !f.harmonic && (f.confidence ?? 1) >= 0.5 && f.t >= start && f.t < end)
      return keyLabel(midi(f.hz, s.prefs.a4), s.coach.naming)
  }, [frames, start, end, words, s.prefs.a4, s.coach.naming])
  const view = (track: Frame[] | undefined, previous: boolean) => {
    const trace = cueTrace(frames, track, start, end, previous || s.demo)
    const stroke = previous ? 'var(--past)' : 'var(--voice)'
    return (
      <g stroke={stroke}>
        {trace.thin && <path d={trace.thin} strokeWidth="1.1" />}
        {trace.solid && (
          <path
            d={trace.solid}
            strokeWidth={previous ? 1.6 : 2.2}
            strokeDasharray={previous ? '3 3' : undefined}
          />
        )}
        {trace.edges && <path d={trace.edges} strokeWidth="1.4" />}
      </g>
    )
  }
  const prior = useMemo(() => show && past && view(past, true), [frames, past, show, start, end])
  // Live frames are updated in place. Refresh recent corrections less often
  // than the active syllable without polling the recording or audio clock.
  const tick = s.liveOn && start <= s.time ? Math.floor(s.time * (s.time < end ? 24 : 4)) : null
  const reading = useMemo(
    () => show && voice && view(voice, false),
    [frames, voice, show, start, end, s.demo, tick],
  )
  return (
    <>
      {words && <small aria-hidden="true">{name ?? '—'}</small>}
      {show && (past || voice) && (
        <svg
          aria-hidden="true"
          className="cue-print"
          preserveAspectRatio="none"
          viewBox="0 0 100 32"
          fill="none"
        >
          <path d="M0 16H100" stroke="var(--guide)" opacity=".53" strokeWidth="1" />
          {prior}
          {reading}
        </svg>
      )}
    </>
  )
}

export function LyricBar({ s, reading }: { s: Studio; reading: string }) {
  const cues = s.song.lyrics?.cues
  const words = cues && s.showLyrics
  const frames = words ? undefined : s.pitchTarget?.frames
  const notes = useGuideMemo(
    s,
    () =>
      frames
        ? guideNotes(frames, s.prefs.a4).map((n) => ({ ...n, text: keyLabel(n.note, s.coach.naming) }))
        : [],
    [!!words, s.prefs.a4, s.coach.naming],
  )
  const mora = useMemo(
    () => (words && s.song.lyrics?.language === 'ja' && cues ? liveMora(cues, s.song.duration) : undefined),
    [cues, s.song.duration, words],
  )
  if (!s.song.guide) return null
  const items = mora ?? (words ? cues! : notes)
  const index = currentCue(items, s.time)
  const cue = items[index]
  const end = cue
    ? Math.min(
        mora?.[index]?.until ?? s.duration,
        words
          ? Math.min(items[index + 1]?.t ?? s.duration, cue.t + (mora ? 2 : 0.85))
          : notes[index].end + step / 2,
      )
    : 0
  const active = cue && s.time < end
  const center = active ? index : Math.min(index + 1, items.length - 1)
  const editable = cues || ['내 파일', 'YouTube'].includes(s.song.kind)
  const busy = s.liveOn || s.waiting
  const loop = mora && moraLoop(mora, index, s.duration)
  const repeatLabel = mora
    ? loop?.context
      ? tr('앞뒤 모라 반복', 'Repeat in context', '前後と反復')
      : tr('모라 반복', 'Repeat mora', 'モーラ反復')
    : words
      ? ui('이 음절 반복')
      : ui('이 음 반복')
  const editLabel = cues ? ui('발음 편집') : ui('한글 발음 추가')
  const repeat = () => {
    if (!cue) return
    if (loop) {
      rememberMora(s.coach, s.song, cue.t, loop.range)
      return s.setLoop(loop.range)
    }
    const stop = words ? Math.min(items[index + 1]?.t ?? s.duration, cue.t + 2) : end
    s.setLoop([cue.t, Math.min(s.duration, Math.max(stop, cue.t + 0.25))])
  }
  const until = (pos: number) =>
    words
      ? Math.min(mora?.[pos]?.until ?? s.duration, items[pos + 1]?.t ?? s.duration, items[pos].t + 2)
      : Math.min(s.duration, notes[pos].end + step / 2)
  const current = items[center]
  const student = s.song.student
  const take =
    current &&
    student &&
    current.t < student.start + student.samples.length / SR &&
    until(center) > student.start
  const listenLabel = take ? (s.demo ? ui('예시 보컬') : ui('내 보컬')) : ui('가이드')
  const action = words
    ? tr('이 음절 듣기', 'Play syllable', 'この音節を聴く')
    : tr('이 음 듣기', 'Play note', 'この音を聴く')
  const listen = () => {
    if (!current || busy || s.coach.run) return
    const range: Segment = [current.t, until(center)]
    const clip = excerpt(take && student ? student : s.pitchTarget!, range)
    if (clip) s.playFiltered(clip, range, { rewind: true })
  }
  return (
    <div
      className="cue-strip"
      data-words={!!words}
      data-mora={!!mora}
      data-unison={!words && active && cue.text === reading}
    >
      {(!words || mora || s.layout === 'pitch') && items.length > 0 && (
        <div
          className="note-sequence"
          lang={mora ? 'ja' : undefined}
          role="group"
          aria-label={
            mora ? tr('현재와 다음 모라', 'Current and next mora', '今と次のモーラ') : ui('가이드 음 진행')
          }
        >
          {items.slice(Math.max(0, center - 3), center + 4).map((item, i) => {
            const pos = Math.max(0, center - 3) + i
            const mark =
              s.mode === 'record' &&
              !s.coach.run &&
              !s.focus &&
              !s.countIn &&
              !s.waiting &&
              item.t <= s.time &&
              item.t >= (s.song.student?.start ?? Infinity)
            const hint =
              item.text +
              ' · ' +
              seconds(item.t, true) +
              ' ' +
              (mark ? tr('표시', 'Mark', 'マーク') : ui('이동'))
            return (
              <button
                type="button"
                key={pos}
                data-offset={pos - center}
                aria-label={mark || (words && !mora) ? hint : undefined}
                disabled={busy && !mark}
                aria-current={active && pos === index ? 'true' : undefined}
                title={hint}
                style={
                  {
                    gridColumn: pos - center + 4,
                    '--progress': active && pos === index ? (s.time - cue.t) / (end - cue.t) : 0,
                  } as CSSProperties
                }
                onClick={() => {
                  if (mark) return markMoment(s, item.t)
                  if (active && pos === center && !s.mode && !s.coach.run) return listen()
                  s.seek(item.t)
                  if (mora) rememberMora(s.coach, s.song, item.t, s.coach.range)
                }}
              >
                <span>{item.text}</span>
                {s.layout === 'pitch' && <CuePrint s={s} start={item.t} end={until(pos)} words={!!words} />}
              </button>
            )
          })}
        </div>
      )}
      {(!s.liveOn || !mora) && (
        <div className="lyric-bar row">
          {mora && !s.liveOn && (
            <button
              disabled={busy}
              aria-label={tr(
                '일본어 가창 트레이너 열기',
                'Open Japanese singing trainer',
                '日本語歌唱トレーナーを開く',
              )}
              title={tr('일본어 가창 트레이너', 'Japanese singing trainer', '日本語歌唱トレーナー')}
              onClick={() => s.coach.browse('JP', s.activeLoop && s.loop ? s.loop : undefined)}
            >
              {tr('일본어', 'Japanese', '歌唱')}
            </button>
          )}
          {cues && !s.coach.run?.hideLyrics && (
            <button
              aria-pressed={s.showLyrics}
              title={ui('발음')}
              aria-label={ui('발음')}
              onClick={() => {
                s.showLyrics = !s.showLyrics
                s.emit()
              }}
            >
              <Captions />
            </button>
          )}
          {current && !mora && !s.liveOn && !s.coach.run && s.layout === 'pitch' && (
            <button
              disabled={busy}
              className="cue-listen"
              aria-label={action + ' · ' + listenLabel}
              title={current.text + ' · ' + action + ' · ' + listenLabel}
              onClick={listen}
            >
              <Play />
            </button>
          )}
          {!!items.length && (
            <button
              title={repeatLabel}
              aria-label={repeatLabel}
              onClick={repeat}
              disabled={busy || !active || s.duration - (loop?.range[0] ?? cue.t) < 0.21}
            >
              <Repeat2 />
            </button>
          )}
          {editable && (
            <button
              className="edit-lyrics"
              title={editLabel}
              aria-label={editLabel}
              disabled={busy}
              onClick={() => {
                s.stop()
                s.open('lyrics')
              }}
            >
              {cues ? <Pencil /> : <MessageSquarePlus />}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
