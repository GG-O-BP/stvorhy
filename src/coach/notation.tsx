import { Command } from '../Command.tsx'
import { songTitle } from '../i18n/display.ts'
import { ui } from '../i18n/index.ts'
import { useState, useEffect, useRef } from 'react'
import { seconds } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import { putAsset, readAsset } from '../history.ts'
import { ScoreEditor, PdfPage } from './ScoreEditor.tsx'
import { tr, title } from './tools/catalog.ts'
import { newScore, type Sheet } from './score.ts'
import { timedLyrics, scoreFile } from './next/material.ts'
import { Box, Num, revealSection, type Props } from './fields.tsx'

export { compressed } from './next/material.ts'
export function ScoreFiles({ s }: Props) {
  const c = s.coach,
    b = c.book,
    p = c.profile
  const [page, set] = useState(1)
  const [pdf, view] = useState('')
  const [draft, setDraft] = useState<Sheet | undefined>(c.draft ?? s.song.sheet)
  const target = useRef<HTMLDivElement>(null)
  const files = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (c.focusFiles && files.current) {
      c.focusFiles = false
      revealSection(files.current)
      files.current.focus({ preventScroll: true })
      files.current.scrollIntoView({ block: 'center' })
      return
    }
    if (!c.focusDraft || !target.current) return
    c.focusDraft = false
    revealSection(target.current)
    const input = target.current.querySelector('input')
    input?.focus({ preventScroll: true })
    target.current.scrollIntoView({ block: 'start' })
  }, [c])
  const [version, next] = useState(0)
  const keep = (d: Sheet) => {
    c.draft = d
    setDraft(d)
  }
  const create = (d: Sheet) => {
    keep(d)
    next((n) => n + 1)
  }
  const load = async (f: File) => {
    if (f.size > 32 * 1024 * 1024) throw Error('32MB 이하 파일을 선택하세요.')
    const ext = f.name.split('.').at(-1)?.toLowerCase()
    const source = s.song.uid!,
      t = s.time
    if (ext === 'pdf') {
      const id = crypto.randomUUID()
      if (!new TextDecoder().decode(await f.slice(0, 5).arrayBuffer()).startsWith('%PDF-'))
        throw Error('PDF를 확인하세요.')
      await putAsset(p, id, new Blob([f], { type: 'application/pdf' }))
      if (c.profile === p)
        c.update({ sheets: [...b.sheets, { id, source, name: f.name, t, page, tempo: c.tempo }] })
      return
    }
    if (ext === 'lrc') {
      const cues = timedLyrics(await f.text(), s.duration)
      if (s.song.uid === source && p === c.profile) await s.updateLyrics({ language: 'ja', cues })
      return
    }
    const draft = await scoreFile(f, s.prefs.bpm)
    if (s.song.uid === source && p === c.profile) create(draft)
  }
  return (
    <Box
      title={ui('악보와 시간 가사')}
      detail={ui(
        'MIDI 0·1, MusicXML·MXL의 성부를 나눠 연습하세요. LRC는 기존 가사를 교체합니다. PDF는 현재 위치와 쪽을 연결합니다.',
      )}
    >
      <Num title={ui('PDF 쪽')} min={1} max={999} value={page} set={set} />
      <label>
        {ui('자료 추가')}
        <input
          type="file"
          ref={files}
          accept=".mid,.midi,.musicxml,.xml,.mxl,.pdf,.lrc"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void load(f).catch(s.error)
            e.target.value = ''
          }}
        />
      </label>
      <div className="tools">
        <button onClick={() => create(newScore(s.prefs.bpm))}>{ui('빈 악보에서 시작')}</button>
        {s.song.sheet && (
          <button onClick={() => create(s.song.sheet!)}>{ui('곡에 저장한 악보 불러오기')}</button>
        )}
      </div>
      {draft && (
        <div ref={target} style={{ scrollMarginTop: 70 }}>
          {c.scoreReturn?.song === s.song && (
            <button
              onClick={() => {
                const v = c.scoreReturn!
                c.scoreReturn = undefined
                c.browse(v.id, v.range)
              }}
            >
              ↩ {title(c.scoreReturn.id)} · {tr('이어 하기', 'Continue', '戻る')}
            </button>
          )}
          <ScoreEditor key={version} s={s} initial={draft} keep={keep} />
        </div>
      )}
      {s.song.lyrics && (
        <button
          onClick={() =>
            void saveFile(
              songTitle(s.song) + '.lrc',
              new TextEncoder().encode(
                s.song.lyrics!.cues.map((v) => '[' + seconds(v.t, true) + ']' + v.text).join('\n'),
              ),
              'text/plain',
            ).catch(s.error)
          }
        >
          {ui('시간 가사 내보내기')}
        </button>
      )}
      {b.sheets
        .filter((m) => m.source === s.song.uid)
        .map((m) => (
          <div key={m.id}>
            <div className="coach-item">
              <button onClick={() => view(m.id === pdf ? '' : m.id)}>
                {m.id === pdf ? ui('닫기') : ui('악보 보기')}
              </button>
              <button
                onClick={() => {
                  s.seek((m.t * (m.tempo ?? c.tempo)) / c.tempo)
                  s.open(null)
                }}
              >
                {seconds((m.t * (m.tempo ?? c.tempo)) / c.tempo)} · {m.name} {m.page}
                {ui('쪽')}
              </button>
              <button
                onClick={() =>
                  void readAsset<Blob>(p, m.id)
                    .then(async (f) =>
                      saveFile(m.name, new Uint8Array(await f.arrayBuffer()), 'application/pdf'),
                    )
                    .catch(s.error)
                }
              >
                {ui('원본 PDF 저장')}
              </button>
              <Command
                onClick={() => {
                  if (c.update({ sheets: b.sheets.filter((x) => x !== m) }))
                    void putAsset(p, m.id, null).catch(s.error)
                }}
                symbol="delete"
                label={ui('삭제')}
              />
            </div>
            {m.id === pdf && <PdfPage s={s} id={m.id} page={m.page} />}
          </div>
        ))}
    </Box>
  )
}
