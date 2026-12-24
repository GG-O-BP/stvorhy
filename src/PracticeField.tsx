import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Bookmark, Check, Play, Undo2, X, Pointer } from 'lucide-react'
import { clamp, keyLabel, seconds, SR } from './audio/core.ts'
import { tr } from './coach/tools/catalog.ts'
import { currentCue } from './phrase.ts'
import { markedRange, tappedGuide } from './field.ts'
import type { Studio } from './studio.ts'
import { ui } from './i18n/index.ts'

const scale = [60, 62, 64, 65, 67, 69, 71, 72]

// One standing wave per key. Higher notes have more nodes and a higher
// starting point. These strings respond to glissandi as well as single taps.
const stems = scale.map(() => 0.03)
// Rasterize the 216 paths at the displayed size, once per resize. Each key
// keeps its own transform for plucks, inside the shared breathing animation.
function drawString(canvas: HTMLCanvasElement, i: number, w: number, h: number) {
  if (!w || !h || (canvas.width === w && canvas.height === h)) return
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.scale(w / 100, h / 300)
  const y = 172 - 12.7 * (scale[i] - 60)
  ctx.strokeStyle = 'rgba(221,231,227,.16)'
  ctx.beginPath()
  ctx.moveTo(50, 0)
  ctx.lineTo(50, 292)
  ctx.stroke()
  ctx.fillStyle = '#e4ff8b'
  ctx.beginPath()
  ctx.arc(50, y, 3.6, 0, Math.PI * 2)
  ctx.fill()
  const ink = ctx.createLinearGradient(0, y, 0, 291)
  ink.addColorStop(0, '#f5ffd5')
  ink.addColorStop(0.42, '#d7fe65')
  ink.addColorStop(0.86, '#4dca96')
  ink.addColorStop(1, 'rgba(77,202,150,.55)')
  ctx.strokeStyle = ink
  ctx.lineWidth = 1.35
  for (let j = -13; j <= 13; j++) {
    const a = j / 13
    ctx.globalAlpha = 0.75 - 0.32 * Math.abs(a)
    ctx.beginPath()
    ctx.moveTo(50, y)
    for (let k = 1; k < 90; k++) {
      const u = k / 89
      const width = 42 * Math.sin(Math.PI * u) ** 0.7
      const offset = Math.sin((1 + i * 0.5) * Math.PI * u + a * 1.35)
      ctx.lineTo(50 + width * offset, y + u * (291 - y))
    }
    ctx.stroke()
  }
}
const Strings = memo(function Strings() {
  const art = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = art.current!
    const keys = box.querySelectorAll('canvas')
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const ratio = Math.min(devicePixelRatio, 3)
      const w = Math.round((contentRect.width * ratio) / keys.length)
      const h = Math.round(contentRect.height * ratio)
      keys.forEach((key, i) => drawString(key, i, w, h))
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="strings-art" ref={art} aria-hidden="true">
      {scale.map((n) => (
        <canvas key={n} width={0} height={0} />
      ))}
    </div>
  )
})
type Props = { s: Studio }
export function Instrument({ s, sound }: Props & { sound: (n: number) => void }) {
  const draft = 'field-melody'
  const [melody, update] = useState<number[]>(() => s.coach.drafts.get(draft)?.split(',').map(Number) ?? [])
  const keys = useRef<HTMLDivElement>(null)
  const beads = useRef<HTMLDivElement>(null)
  const set = (notes: number[]) => {
    if (notes.length) s.coach.drafts.set(draft, notes.join(','))
    else s.coach.drafts.delete(draft)
    update(notes)
  }
  useLayoutEffect(() => {
    if (beads.current) beads.current.scrollLeft = beads.current.scrollWidth
  }, [melody])
  const name = (n: number) => keyLabel(n, s.coach.naming)
  const pressed = useRef<number | undefined>(undefined)
  const strike = (n: number) => {
    sound(n)
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
      // One wave per strike. Keep the keys themselves stationary and restart
      // from the visible position when gliding rapidly through neighbours.
      const hit = scale.indexOf(n)
      keys.current?.querySelectorAll<HTMLCanvasElement>('.strings-art canvas').forEach((string, i) => {
        const distance = Math.abs(hit - i)
        if (distance > 2) return
        const height = ([20, 8, 3][distance] * 100) / 300
        const from = getComputedStyle(string).transform
        string.getAnimations().forEach((animation) => animation.cancel())
        string.animate(
          [
            { transform: from },
            { transform: 'translateY(-' + height + '%)', offset: 0.22 },
            { transform: 'translateY(' + height * 0.23 + '%)', offset: 0.68 },
            { transform: 'none' },
          ],
          { duration: 445, delay: distance * 42, fill: 'backwards', easing: 'ease-out' },
        )
      })
    }
    if (melody.length >= 32)
      return s.notify(
        tr('멜로디는 32음까지 만들 수 있어요.', 'Up to 32 notes per melody.', 'メロディーは32音までです。'),
      )
    set([...melody, n])
  }
  const practice = () => {
    if (!melody.length || s.waiting || s.liveOn) return
    const phrase = tappedGuide(
      melody,
      s.prefs.bpm,
      s.prefs.a4,
      tr('내가 만든 멜로디', 'My melody', '自分のメロディー'),
    )
    s.coach.practice(phrase, s.prefs.bpm)
    s.play()
  }
  return (
    <div className="instrument">
      <div className="sound-space" ref={keys}>
        <Strings />
        <div
          className="strings"
          role="group"
          aria-label={tr(
            '기준음으로 멜로디 만들기',
            'Play notes to make a melody',
            '基準音でメロディーを作る',
          )}
        >
          {scale.map((n, i) => (
            <button
              key={n}
              className="tone-orb"
              data-last={melody.at(-1) === n}
              style={{ '--stem': stems[i] } as CSSProperties}
              aria-label={name(n) + ' · ' + ui('기준음 듣기')}
              data-pitch={n}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return
                pressed.current = n
                e.currentTarget.setPointerCapture(e.pointerId)
                strike(n)
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const next = Number(
                  document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.tone-orb')?.dataset
                    .pitch,
                )
                if (scale.includes(next) && pressed.current !== next) {
                  pressed.current = next
                  strike(next)
                }
              }}
              onClick={(e) => {
                if (!e.detail) strike(n)
              }}
            >
              <i aria-hidden="true" />
              <span>{name(n)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="melody">
        {melody.length ? (
          <>
            <div ref={beads} className="melody-beads" aria-live="polite">
              {melody.map((n, i) => (
                <span key={i} style={{ '--step': 72 - n + 'px' } as CSSProperties}>
                  {name(n)}
                </span>
              ))}
            </div>
            <button
              title={tr('마지막 음 지우기', 'Undo last note', '最後の音を削除')}
              onClick={() => set(melody.slice(0, -1))}
            >
              <Undo2 />
            </button>
            <button
              className="play-melody"
              onClick={practice}
              title={tr('따라 부르기', 'Sing along', '歌ってみる')}
            >
              <Play />
            </button>
            <button title={tr('멜로디 지우기', 'Clear melody', 'メロディーを消去')} onClick={() => set([])}>
              <X />
            </button>
          </>
        ) : (
          <p title={tr('눌러서 연주', 'Tap to play', 'タップで演奏')}>
            <Pointer />
          </p>
        )}
      </div>
    </div>
  )
}

export function markMoment(s: Studio, position = s.time) {
  const track = s.song.student
  if (s.mode !== 'record' || !track || s.countIn || s.waiting || !s.head || s.current) return
  const t = clamp(position, track.start, track.start + s.head / SR)
  const cues = s.showLyrics && s.pitchGuide ? s.song.lyrics?.cues : undefined
  const cue = cues?.[currentCue(cues, t)]
  const word = cue && t - cue.t < 0.85 ? ' · ' + cue.text : ''
  const text = '★ ' + tr('다시 듣기', 'Listen again', 'もう一度聴く') + word
  if (!s.notes.some((n) => n.marked && Math.abs(t - n.t) < 0.16))
    void s.note([...s.notes, { t, text, marked: true }].sort((a, b) => a.t - b.t))
}

export function Moments({ s }: Props) {
  const track = s.song.student
  const pedal = s.coach.book.pedal === 'KeyM' || s.coach.book.pedalGestures?.code === 'KeyM'
  if (!track || s.mode === 'listen' || s.focus || s.coach.run) return null
  const record = s.mode === 'record'
  const marks = s.notes.filter(
    (n) => n.marked && n.t >= track.start && (record ? n.t <= s.time : markedRange(track, n.t, s.duration)),
  )
  if (!record && !marks.length) return null
  return (
    <div className="moments">
      {record && (
        <button
          aria-label={tr('여기 표시', 'Mark now', 'ここを記録')}
          onClick={() => markMoment(s)}
          aria-keyshortcuts={pedal ? undefined : 'M'}
          disabled={s.waiting || !!s.countIn}
          title={
            tr('레슨 노트에 표시', 'Mark in lesson notes', 'レッスンノートに記録') + (pedal ? '' : ' (M)')
          }
        >
          <Bookmark />
          {!pedal && <kbd>M</kbd>}
        </button>
      )}
      {record ? (
        <span role="status" key={marks.length}>
          {!!marks.length && (
            <>
              <Check /> {seconds(marks.at(-1)!.t, true)} · {marks.length}
            </>
          )}
        </span>
      ) : (
        <>
          <span>{tr('표시한 곳 듣기', 'Replay marks', 'マークを聴く')}</span>
          <div>
            {marks.map((note, i) => {
              const range = markedRange(track, note.t, s.duration)
              if (!range) return null
              const selected = s.activeLoop && s.loop?.[0] === range[0] && s.loop[1] === range[1]
              return (
                <button
                  key={i}
                  aria-pressed={!!selected}
                  title={note.text}
                  disabled={s.waiting}
                  onClick={() => {
                    s.stop()
                    s.setLoop(range)
                    s.auditionTrack('student')
                  }}
                >
                  <Play />
                  {seconds(note.t, true)}
                  {note.text.includes(' · ') && <b>{note.text.split(' · ').slice(1).join(' · ')}</b>}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
