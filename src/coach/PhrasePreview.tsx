import { ui } from '../i18n/index.ts'
import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react'
import type { Props } from './fields.tsx'
import type { Pattern } from './book.ts'
import { keyLabel } from './keys.ts'
import type { ReceivedPhrase } from './keyProtocol.ts'
import { patternDefault, parseBeat, piano } from './piano.ts'
import { SR } from '../audio/core.ts'

export function PhrasePreview({
  s,
  delivery,
  apply,
  discard,
  remaining,
}: Props & {
  delivery: ReceivedPhrase
  remaining: number
  apply?: (p: Partial<Pattern>) => void
  discard: () => void
}) {
  const c = s.coach,
    { pattern, tones } = delivery,
    { root, score, bpm } = pattern
  const style = c.book.naming,
    name = ui('받은 음형 ·') + ' ' + keyLabel(root, style) + ' · ' + bpm + ' BPM'
  const [playing, play] = useState(false)
  const [applied, mark] = useState(false)
  const stop = useRef<(() => void) | undefined>(undefined)
  const cursor = useRef<SVGLineElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState(300)
  useLayoutEffect(() => {
    const host = pane.current!
    const watch = new ResizeObserver(() => setSpace(host.clientWidth))
    watch.observe(host)
    return () => watch.disconnect()
  }, [])
  const saved = c.book.patterns.some(
    (p) => p.root === root && p.score === score && p.bpm === bpm && p.rounds === 1,
  )
  const plot = useMemo(() => {
    let beats = 0
    const tokens = score.split(' ').map((token) => {
      const beat = parseBeat(token),
        start = beats
      beats += beat.length
      return { ...beat, start, note: beat.offset === null ? null : beat.offset + root }
    })
    const low = Math.min(...tones.map((t) => t.note)),
      high = Math.max(...tones.map((t) => t.note))
    const y = (n: number) => 57 - ((n - (low + high) / 2) * 68) / Math.max(7, high - low)
    const scale = Math.max(34, (space - 24) / beats)
    const grid = Array.from({ length: Math.ceil(beats) }, (_, i) => i)
    return { beats, scale, y, grid, tokens, width: Math.ceil(beats * scale) + 24 }
  }, [score, root, tones, space])
  useEffect(() => {
    mark(false)
    if (pane.current) pane.current.scrollLeft = 0
    return () => stop.current?.()
  }, [delivery])
  function audition() {
    if (stop.current) {
      stop.current()
      return
    }
    if (s.liveOn || s.mode || s.stage) {
      s.notify('사용 중인 연습을 먼저 마치세요.')
      return
    }
    c.stopTone?.()
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    const samples = piano(tones, name, s.prefs.a4).guide!.samples
    const duration = (plot.beats * 60) / bpm + 0.24
    const b = ctx.createBuffer(1, Math.max(samples.length, Math.ceil(duration * SR)), SR)
    b.getChannelData(0).set(samples)
    const node = ctx.createBufferSource()
    node.buffer = b
    node.connect(ctx.destination)
    let frame = 0
    const clear = () => {
      node.onended = null
      cancelAnimationFrame(frame)
      node.stop()
      node.disconnect()
      if (c.stopTone === clear) c.stopTone = undefined
      stop.current = undefined
      play(false)
    }
    const start = ctx.currentTime
    function update() {
      const line = cursor.current,
        box = pane.current
      if (!line || !box) return
      const value = Math.min(plot.beats, Math.max(0, ((ctx.currentTime - start - 0.24) * bpm) / 60))
      const width = line.ownerSVGElement!.viewBox.baseVal.width
      const x = 12 + (value * (width - 24)) / plot.beats
      line.setAttribute('transform', 'translate(' + x + ' 0)')
      const left = (x * line.ownerSVGElement!.clientWidth) / width
      if (left < box.scrollLeft || left > box.scrollLeft + box.clientWidth - 10) box.scrollLeft = left - 10
      frame = requestAnimationFrame(update)
    }
    node.onended = clear
    node.start(start)
    c.stopTone = stop.current = clear
    play(true)
    frame = requestAnimationFrame(update)
    void ctx.resume().catch((e) => {
      if (stop.current === clear) {
        clear()
        s.error(e)
      }
    })
  }
  return (
    <section className="received-score" aria-label={ui('받은 음형')}>
      <div className="phrase-title">
        <strong>{ui('받은 음형')}</strong>
        <span>
          {keyLabel(root, style)}　{bpm} BPM　{Number(plot.beats.toFixed(3))}
          {ui('박')}
        </span>
        <button
          onClick={discard}
          aria-label={remaining ? ui('받은 음형 닫고 다음 보기') : ui('받은 음형 닫기')}
        >
          {remaining ? ui('다음') + ' ' + remaining + ui('개') : ui('닫기')}
        </button>
      </div>
      <div ref={pane} className="phrase-scroll" tabIndex={0} role="region" aria-label={ui('받은 음형 악보')}>
        <svg
          style={{ width: plot.width, height: 116 }}
          height={116}
          viewBox={'0 0 ' + plot.width + ' 116'}
          preserveAspectRatio="none"
          role="img"
          aria-label={plot.tokens
            .map(
              ({ note, accent, length }) =>
                (note == null ? ui('쉼') : (accent ? ui('강세') + ' ' : '') + keyLabel(note, style)) +
                ' ' +
                length +
                ui('박'),
            )
            .join(', ')}
        >
          {plot.grid.map((i) => (
            <line
              key={i}
              x1={12 + i * plot.scale}
              x2={12 + i * plot.scale}
              y1={7}
              y2={109}
              stroke={i % 4 ? '#d6dfd8' : '#afbeb5'}
            />
          ))}
          {plot.tokens.map(({ start, note, length, accent }, i) => {
            const w = length * plot.scale,
              x = 12 + start * plot.scale,
              y = note == null ? 60 : plot.y(note)
            return (
              <g key={i}>
                {note == null ? (
                  <path d={'M' + x + ' 61h' + Math.max(1, w - 3)} stroke="#697970" strokeDasharray="2 3" />
                ) : (
                  <path
                    d={'M' + x + ' ' + y + 'h' + Math.max(2, w - 3)}
                    stroke={accent ? '#aa4c1f' : '#1a614a'}
                    strokeWidth={accent ? 7 : 5}
                  />
                )}
                {accent && note != null && (
                  <path
                    d={'M' + x + ' ' + (y - 8) + 'l8 -2 -8 -2'}
                    stroke="#96471f"
                    strokeWidth="1.5"
                    fill="none"
                  />
                )}
                {w >= (note == null ? 16 : 19) && (
                  <text x={x + 2} y={y + 16} fill="#193e31" fontSize={w < 28 ? 10 : 12}>
                    {note == null ? ui('쉼') : keyLabel(note, style)}
                  </text>
                )}
              </g>
            )
          })}
          <line
            ref={cursor}
            visibility={playing ? 'visible' : 'hidden'}
            y1={2}
            y2={114}
            stroke="#142c27"
            strokeWidth={2}
          />
        </svg>
      </div>
      <div className="tools">
        <button onClick={audition}>{playing ? ui('미리 듣기 중지') : ui('미리 듣기')}</button>
        <button
          disabled={!apply}
          onClick={() => {
            apply?.({ ...pattern, rounds: 1, turn: undefined })
            mark(true)
          }}
        >
          {ui('내 음형에 적용')}
        </button>
        <button
          disabled={saved}
          onClick={() =>
            c.update({ patterns: [{ ...patternDefault, ...pattern, name }, ...c.book.patterns] })
          }
        >
          {saved ? ui('교재에 저장됨') : ui('교재로 저장')}
        </button>
      </div>
      <small aria-live="polite">
        {applied
          ? ui('시작음과 빠르기, 음형을 편집기에 적용했습니다.')
          : saved
            ? ui('저장한 음형을 아래 교재에서 다시 열 수 있습니다.')
            : ui('내 음형에 적용하면 편집 중인 음을 한 차례 분량으로 바꿉니다.')}
      </small>
    </section>
  )
}
