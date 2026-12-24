import { useEffect, useRef, useMemo, useState } from 'react'
import { SR, seconds, type Segment, type Track } from '../../audio/core.ts'
import { tr } from '../tools/catalog.ts'
import { context, span, needVoice, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { heardPhrase, advanceNote, hearRange, type Review } from './earReview.ts'
import { PhraseCheck } from './PhraseCheck.tsx'

const ordinal = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']
function windowIn(track: Track | undefined, q: Segment): Segment | undefined {
  if (!track) return
  const a = Math.max(q[0], track.start),
    b = Math.min(q[1], track.start + track.samples.length / SR)
  return b > a ? [a, b] : undefined
}

export default function HearResults(p: ToolProps) {
  const { s, r, player } = p,
    { voice, take, guide, song, c, go } = context(p)
  const { notes: rows, hold } = useMemo<Review>(
    () => (take ? heardPhrase(song, take, r) : { notes: [] }),
    [
      take,
      take?.edits,
      take?.conditions,
      voice,
      voice?.frames,
      guide,
      guide?.frames,
      song.lyrics,
      r[0],
      r[1],
    ],
  )
  const [position, set] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const i = Math.min(position, rows.length - 1),
    active = rows[i]
  const errors = rows.filter((v) => v.fault).length
  const original = tr('원음 듣기', 'Hear recording', '録音を聴く')
  const target = tr('목표음 듣기', 'Hear guide', '目標音を聴く')
  const q: Segment = active ? hearRange(active.range, [0, s.duration], 0.23) : r
  const recorded = windowIn(voice, q),
    guided = windowIn(guide, q)
  useEffect(() => {
    set(0)
  }, [take?.id, r[0], r[1]])
  const retry = () => {
    if (!s.liveOn && voice && take && !s.waiting)
      record(
        p,
        { tag: 'listen', text: String(active?.index ?? 0) },
        { reviewCriteria: take.conditions?.criteria, intent: take.conditions?.intent },
        active && !s.free ? q : r,
      )
  }
  const step = (d: number, errors = false) => {
    player.stop()
    set(advanceNote(rows, i, d, errors))
  }
  const play = (guideOnly = false) => {
    const track = guideOnly ? guide : voice
    if (!track || s.liveOn) return
    const clip = guideOnly ? guided : recorded
    if (clip) player.play(guideOnly ? target : original, [track], clip)
  }
  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>('.tool-detail')
    if (!host || !take || !voice) return
    const handle = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.metaKey ||
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        s.liveOn ||
        s.waiting ||
        c.tool !== 'N131'
      )
        return
      if (e.target instanceof Element && e.target.closest('input,select,textarea,summary')) return
      if (
        (!rows.length && e.code.startsWith('Arrow')) ||
        (!errors && (e.code === 'ArrowDown' || e.code === 'ArrowUp'))
      )
        return
      switch (e.code) {
        case 'ArrowLeft':
          step(-1)
          break
        case 'ArrowRight':
          step(1)
          break
        case 'ArrowDown':
          step(1, true)
          break
        case 'ArrowUp':
          step(-1, true)
          break
        case 'KeyP':
          play()
          break
        case 'KeyG':
          play(true)
          break
        case 'KeyR':
          retry()
          break
        default:
          return
      }
      e.preventDefault()
    }
    host.addEventListener('keydown', handle)
    return () => host.removeEventListener('keydown', handle)
  })
  if (!voice || !take) return needVoice()
  const { delta, entry, duration } = active ?? {}
  const detail =
    delta == null
      ? ''
      : Math.abs(delta) < 5
        ? tr('음높이 일치', 'On pitch', '一致')
        : (delta > 0 ? tr('높음', 'High', '高め') : tr('낮음', 'Low', '低め')) +
          ' ' +
          Math.abs(delta) +
          ' ' +
          tr('센트', 'cents', 'セント')
  const timing =
    entry == null
      ? ''
      : Math.abs(entry) < 5
        ? tr('제때 진입', 'On time', '時間通り')
        : (entry > 0 ? tr('늦게 진입', 'Late', '遅れ') : tr('빨리 진입', 'Early', '早め')) +
          ' ' +
          Math.abs(entry) +
          ' ms'
  const length =
    duration == null || Math.abs(duration) < 5
      ? ''
      : (duration > 0 ? tr('길게', 'Long', '長い') : tr('짧게', 'Short', '短い')) +
        ' ' +
        Math.abs(duration) +
        ' ms'
  return (
    <div ref={ref}>
      <div className="tools">
        <small>{span(r)}</small>
        {take.conditions && take.conditions.range.some((v, j) => Math.abs(v - r[j]) > 0.05) && (
          <button
            onClick={() => {
              p.select(take.conditions!.range)
              set(0)
            }}
          >
            {tr('녹음한 소절 전체로 보기', 'Use recorded phrase', '録音した区間全体に戻る')}
          </button>
        )}
      </div>
      <p>
        {tr(
          '좌우로 음 이동, 위아래로 기준을 벗어난 음 이동. P 원음, G 목표음, R 다시 녹음.',
          'Left/right for notes, up/down for deviations. P recording, G target, R retry.',
          '左右で音移動、上下で範囲外の音へ。P 録音、G 目標、R 再録音。',
        )}
      </p>
      <small>
        {tr('오류 후보', 'Outside target', '基準外')} {errors} · {tr('확인 보류', 'On hold', '保留')}{' '}
        {rows.filter((v) => v.unchecked).length}
      </small>
      {hold && <PhraseCheck key={take.id} hold={hold} />}
      <div
        className="tool-callout heard-note"
        data-note-index={active?.index}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {active ? (
          <>
            <strong>
              {tr(
                (ordinal[active.index - 1] ?? active.index) + ' 번째 음',
                'Note ' + active.index,
                active.index + '音目',
              )}{' '}
              / {rows.length}　
              <span lang={song.lyrics?.language === 'ja' ? 'ja' : undefined}>{active.syllable}</span>
            </strong>
            <p>{[detail, timing, length].filter(Boolean).join(' · ')}</p>
            {!guide
              ? tr('목표 없음 · 청취만', 'No target · listening only', '目標なし・試聴のみ')
              : hold
                ? tr('구간 판정 보류', 'Passage on hold', '区間の判定を保留')
                : active.missing
                  ? tr('소리 또는 대응 미확인', 'Sound or match uncertain', '発声・対応未確認')
                  : active.unchecked
                    ? tr('일부 기준 미확인', 'Some criteria unverified', '一部未確認')
                    : active.fault
                      ? tr('다시 들어 볼 곳', 'Listen again', '聴き直す音')
                      : tr('허용 범위 안', 'Within tolerance', '許容範囲内')}
            <small>
              <span aria-hidden="true">{seconds(active.range[0], true)}</span>
              <span className="sr-only">
                {active.range[0].toFixed(2)} {tr('초', 'seconds', '秒')}
              </span>
              {recorded && <> · P {original}</>}
            </small>
          </>
        ) : (
          <p>
            {tr(
              '음별 판단을 보류합니다. 선택한 소절을 들어 보세요.',
              'No reliable note results. Listen to the phrase.',
              '音別の判定を保留。選択区間を聴いてください。',
            )}{' '}
            {span(q)}
          </p>
        )}
        {!recorded && (
          <small>
            {tr(
              '이 구간에는 내 녹음이 없습니다.',
              'No recording in this range.',
              'この区間に自分の録音はありません。',
            )}
          </small>
        )}
        {guide && !guided && (
          <small>
            {tr(
              '이 구간에는 가이드가 없습니다.',
              'No guide in this range.',
              'この区間にガイドはありません。',
            )}
          </small>
        )}
      </div>
      {active && (
        <div className="tools">
          <button aria-keyshortcuts="ArrowLeft" onClick={() => step(-1)}>
            {tr('이전 음', 'Previous note', '前の音')}
          </button>
          <button aria-keyshortcuts="ArrowRight" onClick={() => step(1)}>
            {tr('다음 음', 'Next note', '次の音')}
          </button>
          <button aria-keyshortcuts="ArrowUp" disabled={!errors} onClick={() => step(-1, true)}>
            {tr('이전 오류', 'Previous deviation', '前のずれ')}
          </button>
          <button aria-keyshortcuts="ArrowDown" disabled={!errors} onClick={() => step(1, true)}>
            {tr('다음 오류', 'Next deviation', '次のずれ')}
          </button>
        </div>
      )}
      <div className="tools">
        <button aria-keyshortcuts="P" disabled={!recorded} onClick={() => play()}>
          ▶ {original}
        </button>
        {guide && (
          <button aria-keyshortcuts="G" disabled={!guided} onClick={() => play(true)}>
            ▶ {target}
          </button>
        )}
        <button aria-keyshortcuts="R" className="primary" onClick={retry}>
          ● {tr('이 구간 다시 녹음', 'Retry selection', 'この区間を再録音')}
        </button>
      </div>
      {take.conditions && !take.conditions.checked && (
        <small>
          {tr(
            '지연 미확인 · 진입 판단 보류',
            'Latency unknown · timing withheld',
            '遅延未確認・入りの判定を保留',
          )}
        </small>
      )}
      <small>
        {tr(
          '안내는 녹음 전에 닫힙니다. 새로 녹음하면 결과가 열립니다.',
          'Closes before recording and reopens after the take.',
          '録音前に閉じ、終了後に結果を開きます。',
        )}
      </small>
      {go('A06')}
    </div>
  )
}
