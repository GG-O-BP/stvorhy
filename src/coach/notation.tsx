import { songTitle } from '../i18n/display.ts'
import { ui } from '../i18n/index.ts'
import { useState, useEffect, useRef } from 'react'
import { seconds } from '../audio/core.ts'
import { saveFile } from '../audio/io.ts'
import { putAsset, readAsset } from '../history.ts'
import { ScoreEditor, PdfPage } from './ScoreEditor.tsx'
import { midiSheet, xmlSheet, type Sheet } from './score.ts'
import { Box, Num, type Props } from './fields.tsx'

export async function compressed(file: Blob) {
  const { unzipSync } = await import('fflate')
  let size = 0
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (!/\.(musicxml|xml)$/i.test(entry.name)) return false
      size += entry.originalSize
      if (size > 16 * 1024 * 1024) throw Error('압축을 풀면 악보가 너무 큽니다.')
      return true
    },
  })
  const text = new TextDecoder()
  const path = new DOMParser()
    .parseFromString(text.decode(files['META-INF/container.xml']), 'application/xml')
    .querySelector('rootfile')
    ?.getAttribute('full-path')
  if (!path || !Object.hasOwn(files, path)) throw Error('MXL 악보의 본문을 찾지 못했습니다.')
  return text.decode(files[path])
}
export function ScoreFiles({ s }: Props) {
  const c = s.coach,
    b = c.book,
    p = c.profile
  const [page, set] = useState(1)
  const [pdf, view] = useState('')
  const [draft, setDraft] = useState<Sheet | undefined>(c.draft ?? s.song.sheet)
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!c.focusDraft || !target.current) return
    c.focusDraft = false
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
      const lines = (await f.text()).split(/\r?\n/)
      const cues = lines
        .flatMap((line) => {
          const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.+)$/)
          return m ? [{ t: Number(m[1]) * 60 + Number(m[2]), text: m[3] }] : []
        })
        .sort((a, b) => a.t - b.t)
      if (!cues.length || cues.some((x, i) => x.t >= s.duration || x.t === cues[i - 1]?.t))
        throw Error('곡 길이 안에 겹치지 않는 LRC 시점이 필요합니다.')
      if (s.song.uid === source && p === c.profile) await s.updateLyrics({ language: 'ko', cues })
      return
    }
    const draft =
      ext === 'mid' || ext === 'midi'
        ? midiSheet(new Uint8Array(await f.arrayBuffer()), f.name)
        : xmlSheet(ext === 'mxl' ? await compressed(f) : await f.text(), f.name, s.prefs.bpm)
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
          accept=".mid,.midi,.musicxml,.xml,.mxl,.pdf,.lrc"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void load(f).catch(s.error)
            e.target.value = ''
          }}
        />
      </label>
      <div className="tools">
        <button
          onClick={() =>
            create({
              title: '새 악보',
              meter: [4, 4],
              selected: 0,
              tempo: [{ at: 0, bpm: s.prefs.bpm }],
              parts: [
                {
                  name: '선율',
                  gain: 0.6,
                  notes: [60, 62, 64, 60].map((note, i) => ({ note, start: i, end: i + 1, text: '아' })),
                },
              ],
            })
          }
        >
          {ui('빈 악보에서 시작')}
        </button>
        {s.song.sheet && (
          <button onClick={() => create(s.song.sheet!)}>{ui('곡에 저장한 악보 불러오기')}</button>
        )}
      </div>
      {draft && (
        <div ref={target} style={{ scrollMarginTop: 70 }}>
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
              <button
                onClick={() => {
                  if (c.update({ sheets: b.sheets.filter((x) => x !== m) }))
                    void putAsset(p, m.id, null).catch(s.error)
                }}
              >
                {ui('삭제')}
              </button>
            </div>
            {m.id === pdf && <PdfPage s={s} id={m.id} page={m.page} />}
          </div>
        ))}
    </Box>
  )
}
