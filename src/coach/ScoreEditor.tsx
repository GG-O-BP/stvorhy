import { Command } from '../Command.tsx'
import { engrave, excerpt, measureStart } from './engrave.ts'
import { tr } from './tools/catalog.ts'
import { ui, format } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { single } from './session.ts'
import { noteName, seconds } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import { PaperOverlay } from './PaperOverlay.tsx'
import { readAsset } from '../history.ts'
import {
  checkScore,
  clock,
  exportMidi,
  exportXml,
  notation,
  renderScore,
  timed,
  type Sheet,
  type Staff,
  type Mark,
} from './score.ts'
import { Check, Field, Num, type Props } from './fields.tsx'

export function Paper({
  sheet,
  cursor,
  select,
  bars = 4,
  active = true,
}: {
  sheet: Sheet
  cursor: number
  select: (i: number) => void
  bars?: number
  active?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const from = measureStart(sheet, cursor, bars)
  const current = useRef({ cursor, active, select })
  current.current = { cursor, active, select }
  const highlight = () => {
    const { cursor, active } = current.current
    const host = ref.current
    if (!host) return
    for (const el of host.querySelectorAll('[data-position]'))
      el.classList.toggle('score-current', active && el.getAttribute('data-position') === String(cursor))
    // Pan only the staff. Moving focus to a note must not scroll a lesson
    // or move the next/previous controls out from under a fingertip.
    const note = host.querySelector('.score-current')
    if (!note || host.scrollWidth <= host.clientWidth) return
    const a = host.getBoundingClientRect(),
      b = note.getBoundingClientRect()
    if (b.left < a.left + 12 || b.right > a.right - 12)
      host.scrollLeft += (b.left + b.right - a.left - a.right) / 2
  }
  useEffect(highlight, [cursor, active])
  useEffect(() => {
    let live = true
    const host = ref.current!
    const draw = async () => {
      try {
        const { xml, positions } = excerpt(sheet, from, bars)
        await engrave(host, xml, positions, bars === 2, () => live)
      } catch {
        if (!live) return
        const { renderAbc } = await import('abcjs')
        if (!live) return
        const { text, positions } = notation(sheet, current.current.cursor, bars)
        renderAbc(host, text, {
          responsive: 'resize',
          staffwidth: Math.max(265, host.clientWidth - 30),
          add_classes: true,
          clickListener: (el) => {
            const pos = positions.get(el.startChar ?? -1)
            if (pos != null && pos >= 0) current.current.select(pos)
          },
        })
        const ids = [...positions.values()].filter((n) => n >= 0)
        host
          .querySelectorAll('.abcjs-note')
          .forEach((node, i) => node.setAttribute('data-position', String(ids[i])))
      }
      if (live) highlight()
    }
    void draw().catch(() => {
      if (live) host.textContent = '표시할 수 없는 기보입니다. 아래 음표 목록을 사용하세요.'
    })
    return () => {
      live = false
    }
  }, [sheet, from, bars])
  return (
    <div
      className="score-paper"
      role="region"
      aria-label={ui('악보')}
      tabIndex={0}
      ref={ref}
      onClick={(e) => {
        const node = (e.target as Element).closest('[data-position]')
        if (node) select(Number(node.getAttribute('data-position')))
      }}
    />
  )
}
export function ScoreEditor({ s, initial, keep }: { initial: Sheet; keep: (sheet: Sheet) => void } & Props) {
  const c = s.coach
  const [cursor, select] = useState(0),
    [undo, save] = useState<Sheet[]>([]),
    [redo, forward] = useState<Sheet[]>([])
  const sheet = initial,
    p = sheet.parts[sheet.selected],
    n = p.notes[cursor] ?? p.notes[0]
  const sec = clock(sheet.tempo),
    beat = sheet.tempo.find((t) => t.at === n.start)
  const use = (next: Sheet, index = cursor) => {
    keep(next)
    select(Math.min(next.parts[next.selected].notes.length - 1, index))
  }
  const change = (partial: Partial<Sheet>, index = cursor) => {
    try {
      const next = checkScore({ ...sheet, ...partial })
      save([...undo.slice(-30), sheet])
      forward([])
      use(next, index)
    } catch {
      s.notify('앞뒤 음표와 겹치지 않도록 위치와 길이를 확인하세요.')
    }
  }
  const part = (value: Partial<Staff>, i = sheet.selected, index = cursor) =>
    change({ parts: sheet.parts.map((x, j) => (i === j ? { ...x, ...value } : x)) }, index)
  const edit = (m: Partial<Mark>) => part({ notes: p.notes.map((v) => (v === n ? { ...v, ...m } : v)) })
  const shift = (m: number) => part({ notes: p.notes.map((v) => ({ ...v, note: v.note + m })) })
  const tempo = (bpm?: number) =>
    change({
      tempo: [...sheet.tempo.filter((t) => t.at !== n.start), ...(bpm ? [{ at: n.start, bpm }] : [])].sort(
        (a, b) => a.at - b.at,
      ),
    })
  const perform = (focus: number, others: number, blind = false) => {
    try {
      const song = renderScore(sheet, s.prefs.a4)
      c.practice(song, Math.min(220, Math.max(40, Math.round(sheet.tempo[0].bpm))))
      const holds = timed(sheet)
        .filter((v) => v.hold)
        .map((v) => ({ source: song.uid!, t: v.end }))
      if (holds.length) c.update({ holds: [...c.book.holds, ...holds] })
      s.mix.guide = focus
      s.mix.backing = others
      if (blind) c.start({ ...single, stage: '시창', role: '실전' })
      s.emit()
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <>
      <div className="tools">
        <button
          onClick={() => {
            c.draft = sheet
            c.browse('N099')
          }}
        >
          {tr('내보내기 전 비교', 'Verify export', '出力前に比較')}
        </button>
        <button
          onClick={() => {
            c.draft = sheet
            c.browse('N096')
          }}
        >
          {tr('마디 위치 연결', 'Align bars', '小節を同期')}
        </button>
      </div>
      <Field title={ui('악보 제목')} value={sheet.title} set={(title) => change({ title })} />
      <div className="tools">
        <Command
          symbol="undo"
          label={ui('되돌리기')}
          disabled={!undo.length}
          onClick={() => {
            forward([...redo, sheet])
            use(undo.at(-1)!)
            save(undo.slice(0, -1))
          }}
        />
        <button
          disabled={!redo.length}
          onClick={() => {
            save([...undo, sheet])
            use(redo.at(-1)!)
            forward(redo.slice(0, -1))
          }}
        >
          {ui('다시 적용')}
        </button>
        <button
          disabled={sheet.parts.length >= 64}
          onClick={() =>
            change({ parts: [...sheet.parts, { ...p, name: p.name + ' 2' }], selected: sheet.parts.length })
          }
        >
          {ui('성부 복제')}
        </button>
        <Command
          symbol="delete"
          label={ui('성부 삭제')}
          disabled={sheet.parts.length === 1}
          onClick={() => change({ parts: sheet.parts.filter((x) => x !== p), selected: 0 }, 0)}
        />
      </div>
      <div className="fields">
        <label>
          {ui('내 성부')}
          <select
            aria-label={ui('내 성부')}
            value={sheet.selected}
            onChange={(e) => change({ selected: +e.target.value }, 0)}
          >
            {sheet.parts.map((v, i) => (
              <option key={i} value={i}>
                {i + 1}　{v.name}
              </option>
            ))}
          </select>
        </label>
        <Field title={ui('성부 이름')} value={p.name} set={(name) => part({ name })} />
      </div>
      <Paper sheet={sheet} cursor={cursor} select={select} />
      <div className="tools">
        <button disabled={!cursor} onClick={() => select(cursor - 1)}>
          {ui('이전 음')}
        </button>
        <button onClick={() => void c.tones([n.note]).catch(s.error)}>
          {format('{} 듣기', noteName(n.note))}
        </button>
        <button disabled={cursor >= p.notes.length - 1} onClick={() => select(cursor + 1)}>
          {ui('다음 음')}
        </button>
        <button onClick={() => shift(-1)}>{ui('성부 ♭')}</button>
        <button onClick={() => shift(1)}>{ui('성부 ♯')}</button>
      </div>
      <label>
        {ui('음표와 가사')}
        <select value={p.notes.indexOf(n)} onChange={(e) => select(+e.target.value)}>
          {p.notes.map((v, i) => (
            <option key={i} value={i}>
              {i + 1}　{seconds(sec(v.start), true)}　{noteName(v.note)}　{v.text}
            </option>
          ))}
        </select>
      </label>
      <div className="fields">
        <Num title={ui('음높이 (MIDI)')} value={n.note} min={0} max={127} set={(note) => edit({ note })} />
        <Num
          title={ui('시작 (4분음표 수)')}
          value={n.start}
          min={0}
          max={20000}
          step={0.125}
          set={(start) => edit({ start, end: start + (n.end - n.start) })}
        />
        <Num
          title={ui('길이 (4분음표 수)')}
          value={n.end - n.start}
          min={1 / 480}
          max={48}
          step={0.125}
          set={(length) => edit({ end: n.start + length })}
        />
        <Num
          title={ui('이 음부터 BPM')}
          value={beat?.bpm ?? sheet.tempo.filter((v) => v.at <= n.start).at(-1)!.bpm}
          min={10}
          max={600}
          set={(bpm) => tempo(bpm)}
        />
        <Field title={ui('음절')} value={n.text ?? ''} set={(text) => edit({ text })} />
        <label>
          {ui('장식음 (MIDI 순서)')}
          <input
            key={cursor + '-' + n.grace?.join(',')}
            placeholder={ui('예) 62 64')}
            defaultValue={n.grace?.join(' ') ?? ''}
            onBlur={(e) => {
              const value = e.target.value.trim()
              const grace = value ? value.split(/\s+/).map(Number) : []
              if (grace.length > 16 || grace.some((v) => !Number.isInteger(v) || v < 0 || v > 127)) {
                e.target.value = n.grace?.join(' ') ?? ''
                s.notify('0~127 사이의 장식음을 최대 16개 적으세요.')
                return
              }
              if (value !== (n.grace ?? []).join(' ')) edit({ grace })
            }}
          />
        </label>
        <Field title={ui('코드')} value={n.chord ?? ''} set={(chord) => edit({ chord })} />
        <Check title={ui('강세')} value={!!n.accent} set={(accent) => edit({ accent })} />
        <Check title={ui('늘임표')} value={!!n.hold} set={(hold) => edit({ hold })} />
      </div>
      <div className="tools">
        <button
          onClick={() => {
            const d = n.end - n.start
            part(
              {
                notes: [
                  ...p.notes.slice(0, cursor + 1),
                  { start: n.end, end: n.end + d, note: n.note },
                  ...p.notes.slice(cursor + 1).map((x) => ({ ...x, start: x.start + d, end: x.end + d })),
                ],
              },
              sheet.selected,
              cursor + 1,
            )
          }}
        >
          {ui('다음 음 삽입')}
        </button>
        <button disabled={p.notes.length < 2} onClick={() => part({ notes: p.notes.filter((x) => x !== n) })}>
          {ui('쉼표로 바꾸기')}
        </button>
        {beat && beat.at > 0 && <button onClick={() => tempo()}>{ui('속도 변화 삭제')}</button>}
      </div>
      <p>
        {sheet.meter.join('/')}
        {ui('박자 ·')} {sheet.tempo.length}
        {ui('개 템포 지점 · 늘임표에서 일반 재생 대기')}
      </p>
      {sheet.parts.map(
        (v, i) =>
          i !== sheet.selected && (
            <div className="fields" key={i}>
              <Check title={v.name + ' ' + ui('끄기')} value={!!v.mute} set={(mute) => part({ mute }, i)} />
              <Num
                title={v.name + ' ' + ui('음량 (%)')}
                value={Math.round(100 * v.gain)}
                min={0}
                max={100}
                set={(value) => part({ gain: value / 100 }, i)}
              />
            </div>
          ),
      )}
      <p>{ui('한 음의 여러 음절은 /로 구분합니다. 장식음은 본음 앞부분에서 연주합니다.')}</p>
      <p>
        {ui('연습으로 열면 악보와 함께 보관할 수 있습니다. MIDI 내보내기는 음표·가사·템포를 포함합니다.')}
      </p>
      <div className="tools">
        <button className="primary" onClick={() => perform(0.8, 0.32)}>
          {ui('내 성부 강조')}
        </button>
        <button onClick={() => perform(0, 0, true)}>{ui('이 악보로 시창 시험')}</button>
        <button disabled={sheet.parts.length === 1} onClick={() => perform(0.52, 0.76)}>
          {ui('균형 연습')}
        </button>
        <button
          disabled={!sheet.parts.some((v) => v !== p && !v.mute && v.gain)}
          onClick={() => perform(0, 0.85)}
        >
          {ui('내 성부 빼기')}
        </button>
        <button
          onClick={() => void saveFile(sheet.title + '.mid', exportMidi(sheet), 'audio/midi').catch(s.error)}
        >
          {ui('MIDI 저장')}
        </button>
        <button
          onClick={() =>
            void saveFile(
              sheet.title + '.musicxml',
              new TextEncoder().encode(exportXml(sheet)),
              'application/vnd.recordare.musicxml+xml',
            ).catch(s.error)
          }
        >
          {ui('MusicXML 저장')}
        </button>
      </div>
    </>
  )
}
export function PdfPage({ s, id, page }: { id: string; page: number } & Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [painted, ready] = useState(0)
  const profile = s.coach.profile
  const [index, move] = useState(page),
    [count, total] = useState(0)
  useEffect(() => {
    let disposed = false,
      close: (() => void) | undefined
    void (async () => {
      const f = await readAsset<Blob>(profile, id)
      if (!f) throw Error('저장한 PDF를 찾을 수 없습니다.')
      const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
      const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
      lib.GlobalWorkerOptions.workerSrc = worker.default
      const data = await f.arrayBuffer()
      if (disposed) return
      const task = lib.getDocument({
        data,
        enableXfa: false,
        useSystemFonts: true,
        stopAtErrors: true,
        maxImageSize: 16e6,
      })
      close = () => void task.destroy()
      const pdf = await task.promise
      if (disposed) return
      total(pdf.numPages)
      if (index > pdf.numPages) {
        move(pdf.numPages)
        return
      }
      const sheet = await pdf.getPage(index)
      if (disposed || !ref.current) return
      const base = sheet.getViewport({ scale: 1 })
      const viewport = sheet.getViewport({ scale: Math.min(1560 / base.width, 2400 / base.height) })
      ref.current.width = viewport.width
      ref.current.height = viewport.height
      await sheet.render({ canvas: ref.current, viewport }).promise
      if (!disposed) ready(index)
    })().catch((e) => {
      if (!disposed) s.error(e)
    })
    return () => {
      disposed = true
      close?.()
    }
  }, [s, profile, id, index])
  return (
    <>
      <PaperOverlay
        key={index}
        s={s}
        id={id}
        page={index}
        count={count}
        ready={painted === index}
        move={move}
      >
        <canvas className="pdf-paper" ref={ref} aria-label={ui('악보') + ' ' + index + ui('쪽')} />
      </PaperOverlay>
      <div className="tools">
        <button disabled={index <= 1} onClick={() => move(index - 1)}>
          {ui('이전 쪽')}
        </button>
        {index} / {count}
        <button disabled={index >= count} onClick={() => move(index + 1)}>
          {ui('다음 쪽')}
        </button>
      </div>
    </>
  )
}
