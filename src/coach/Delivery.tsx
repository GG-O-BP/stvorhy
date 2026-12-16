import { ui, format, locale } from '../i18n/index.ts'
import { useState, useEffect, useRef } from 'react'
import { Play, X } from 'lucide-react'
import { ClipPlayer } from '../ClipPlayer.tsx'
import { wave } from '../audio/mix.ts'
import { read, type Summary } from '../history.ts'
import type { Assignment } from './book.ts'
import { matchingTake, receiptOf } from './submissions.ts'
import type { Props } from './fields.tsx'
import './delivery.css'

export function takeLabel(record: Summary, number: number) {
  return [
    format('{}회차', number),
    record.seconds.toFixed(1) + ui('초'),
    new Date(record.created).toLocaleString(locale, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    record.alias,
  ]
    .filter(Boolean)
    .join('　')
}

export function ListenTake({ s, record }: Props & { record: Summary }) {
  const [url, show] = useState('')
  const [busy, set] = useState(false)
  const player = useRef<HTMLAudioElement>(null)
  const serial = useRef(0)
  useEffect(
    () => () => {
      serial.current++
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  const preview = async () => {
    if (url) {
      player.current?.pause()
      show('')
      return
    }
    if (s.liveOn || s.waiting || busy) return
    const request = ++serial.current
    set(true)
    try {
      const track = (await read(record.id))?.student
      if (request !== serial.current || !s.coach.records.some((r) => r.id === record.id) || s.liveOn) return
      if (!track?.samples.length) throw Error('재생할 녹음을 확인하세요.')
      s.stop()
      show(URL.createObjectURL(new Blob([wave(track.samples)], { type: 'audio/wav' })))
    } catch (e) {
      s.error(e)
    } finally {
      if (request === serial.current) set(false)
    }
  }
  return (
    <div className="take-listen">
      <button onClick={() => void preview()} disabled={busy} aria-expanded={!!url}>
        {url ? <X size={15} /> : <Play size={15} />}
        {url ? ui('미리 듣기 닫기') : busy ? ui('불러오는 중') : ui('대표본 미리 듣기')}
      </button>
      {url && (
        <ClipPlayer
          player={player}
          autoPlay
          url={url}
          label={ui('선택한 대표본')}
          playing={(on) => {
            if (on)
              player.current
                ?.closest('.coach')
                ?.querySelectorAll<HTMLMediaElement>('audio,video')
                .forEach((el) => {
                  if (el !== player.current) el.pause()
                })
          }}
        />
      )}
    </div>
  )
}

export function SubmissionHistory({ s, item }: Props & { item: Assignment }) {
  const prior = item.prior ?? [],
    answers = (item.replies ?? []).filter(
      (row) => row.receipt !== receiptOf(item) || row.reply !== item.reply,
    )
  if (!prior.length && !answers.length) return null
  const rows = s.coach.records.filter((r) => matchingTake(item, r))
  const current = receiptOf(item)
  const previous = answers.filter((r) => r.receipt === current && r.reply !== item.reply)
  const retired = answers.filter((r) => r.receipt !== current && !prior.some((x) => x.receipt === r.receipt))
  return (
    <details className="delivery-archive">
      <summary>
        {ui('제출·답변 이력　이전 제출')} {prior.length}
        {ui('건 · 답변')} {answers.length}
        {ui('건')}
      </summary>
      {previous.map((v) => (
        <p key={v.id}>
          {ui('수정 전 답변')}
          {'　'}
          {v.reply}
        </p>
      ))}
      {[...prior].reverse().map((row, i) => {
        const record = rows.find((r) => r.id === row.take)
        const linked = answers.filter((r) => r.receipt === row.receipt)
        return (
          <div className="prior-turn" key={row.receipt}>
            <small>
              {ui('이전 제출')} {prior.length - i}　{row.at ? new Date(row.at).toLocaleString(locale) : ''}
            </small>
            <b>{row.question || ui('질문 없음')}</b>
            {linked.length ? (
              linked.map((v) => (
                <p key={v.id}>
                  {ui('강사 답변')}
                  {'　'}
                  {v.reply}
                </p>
              ))
            ) : (
              <p>{ui('아직 답변이 없습니다.')}</p>
            )}
            {record && (
              <button onClick={() => void s.recall(record)}>
                {ui('이 제출본 열기')}
                {'　'}
                {record.seconds.toFixed(1)}
                {ui('초')}
              </button>
            )}
          </div>
        )
      })}
      {retired.map((v) => (
        <p key={v.id}>
          {ui('이전 제출본')}
          {'　'}
          {v.reply}
        </p>
      ))}
    </details>
  )
}
