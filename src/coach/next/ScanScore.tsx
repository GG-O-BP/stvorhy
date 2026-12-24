import { useRef, useState, useEffect, useMemo } from 'react'
import { noteName } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { Num, Check } from '../fields.tsx'
import { context, Choose, type ToolProps } from '../tools/shared.tsx'
import { tr, label } from '../tools/catalog.ts'
import { ScoreEditor } from '../ScoreEditor.tsx'
import { renderScore, type Sheet } from '../score.ts'
import { SheetInput } from './Align.tsx'
import {
  deskew,
  drawSheet,
  correctPage,
  countBars,
  detected,
  imageScore,
  type StaffMark,
} from './scoreImage.ts'
import { scoreAudit, printedScore, scoreDiff, type AuditField } from './scoreAudit.ts'
import { scoreFile } from './material.ts'

function Photo(p: ToolProps) {
  const { s } = p,
    { c } = context(p)
  const [page, number] = useState(1),
    [source, open] = useState<HTMLCanvasElement>(),
    [tilt, rotate] = useState(0)
  const [crop, change] = useState<[number, number, number, number]>([0, 0, 100, 100]),
    [title, name] = useState('')
  const [marks, set] = useState<StaffMark[]>([]),
    [cursor, select] = useState(0),
    [ready, review] = useState(false)
  const [sheet, edit] = useState<Sheet>(),
    [status, show] = useState(''),
    [meter, count] = useState(4)
  const [key, alter] = useState(0),
    [ok, check] = useState(false),
    [adding, mode] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    token = useRef(0)
  const image = useMemo(() => source && correctPage(source, tilt, crop), [source, tilt, crop])
  const current = marks[cursor]
  const grouped = countBars(marks, meter)
  const file = async (f: File) => {
    const version = ++token.current,
      el = document.createElement('canvas')
    show('…')
    try {
      await drawSheet(el, f, page)
      if (version !== token.current) return
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height)
      rotate(deskew(pixels.data, el.width, el.height))
      change([0, 0, 100, 100])
      open(el)
      set([])
      check(false)
      review(false)
      edit(undefined)
      name(f.name)
    } finally {
      if (version === token.current) show('')
    }
  }
  useEffect(() => {
    if (!canvas.current || !image) return
    const el = canvas.current,
      ctx = el.getContext('2d')!
    el.width = image.width
    el.height = image.height
    ctx.drawImage(image, 0, 0)
    ctx.lineWidth = Math.max(1, image.width / 720)
    for (const [i, x] of marks.entries()) {
      const radius = Math.max(7, el.width / 88)
      ctx.strokeStyle = i === cursor ? '#1a53c1' : x.kind === 'unknown' || !x.checked ? '#ab380d' : '#037654'
      ctx.lineWidth = Math.max(1.8, image.width / 700) * (i === cursor ? 2 : 1)
      ctx.strokeRect(x.x - radius, x.y - radius, radius * 2, radius * 2)
      if (x === current) {
        ctx.fillStyle = '#1a53c1'
        ctx.font = 'bold ' + Math.max(12, el.width / 55) + 'px sans-serif'
        ctx.fillText(
          String(i + 1) + ' · ' + (x.kind === 'note' ? noteName(x.note) : x.kind === 'unknown' ? '?' : '𝄽'),
          Math.min(el.width * 0.82, x.x),
          Math.max(radius * 2, x.y - radius * 1.45),
        )
      }
    }
  }, [image, marks, cursor])
  const scan = () => {
    if (!image) return
    const { width: w, height: h } = image
    const data = image.getContext('2d')!.getImageData(0, 0, w, h).data
    const v = detected(data, w, h)
    set(v)
    select(0)
    check(false)
    review(true)
    mode(false)
  }
  const add = (x: number, y: number, part = current?.part ?? 0, bar = current?.bar ?? 0) => {
    check(false)
    select(marks.length)
    set([
      ...marks,
      {
        x,
        y,
        note: current?.note ?? 64,
        bar,
        part,
        beats: 1,
        checked: false,
        kind: 'unknown',
      },
    ])
    mode(false)
  }
  const update = (patch: Partial<StaffMark>) => {
    if (!patch.checked) check(false)
    set(marks.map((m, i) => (i === cursor ? { ...m, ...patch } : m)))
  }
  const focusBar = (part: number, bar: number) => {
    const belongs = (m: StaffMark) => m.part === part && m.bar === bar
    const unchecked = marks.findIndex((m) => belongs(m) && !m.checked)
    const index = unchecked >= 0 ? unchecked : marks.findIndex(belongs)
    if (index >= 0) select(index)
    else if (image) {
      const x = marks.find((m) => m.bar === bar)?.x ?? Math.round(image.width / 2)
      const y = marks.find((m) => m.part === part)?.y ?? Math.round(image.height / 2)
      add(x, y, part, bar)
    }
  }
  useEffect(() => p.player.stop(), [marks, ok, meter, key])
  const checked = useMemo(
    () => imageScore(title, marks, meter, s.prefs.bpm, key, ok),
    [title, marks, meter, key, ok, s.prefs.bpm],
  )
  const preview = (part: number) => {
    if (!checked) return
    try {
      const ref = renderScore({ ...checked, selected: part }, s.prefs.a4)
      p.player.play(checked.parts[part].name, [ref.guide!], [0, ref.duration])
    } catch (e) {
      s.error(e)
    }
  }
  const manual = () =>
    edit({
      title: title || '♪',
      selected: 0,
      parts: [{ name: '#1', gain: 1, notes: [{ start: 0, end: 1, note: 60 }] }],
      tempo: [{ at: 0, bpm: s.prefs.bpm }],
      meter: [meter, 4],
    })
  return (
    <>
      <p>
        {tr(
          '높은음자리표 한 단씩 읽습니다. 기울기와 오선 범위를 맞춘 뒤 음표와 쉼, 조표를 직접 확인하세요.',
          'Read one treble system at a time. Deskew and crop, then verify pitches, rests and key.',
          'ト音記号の一段ずつ。傾きと範囲を調整し、音符・休符・調号を確認。',
        )}
      </p>
      <div className="fields">
        <Num title={tr('PDF 쪽', 'PDF page', 'PDFページ')} value={page} min={1} max={500} set={number} />
        <label>
          {tr('사진 또는 PDF', 'Image or PDF', '画像・PDF')}
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void file(f).catch(s.error)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {status && <p role="status">{status}</p>}
      {image && (
        <>
          {!ready ? (
            <>
              <Num
                title={tr('기울기 보정 (°)', 'Correction (°)', '傾き補正 (°)')}
                value={tilt}
                min={-20}
                max={20}
                step={0.1}
                set={rotate}
              />
              <div className="fields">
                {crop.map((v, i) => (
                  <Num
                    key={i}
                    title={
                      label(['왼쪽|Left|左', '위|Top|上', '오른쪽|Right|右', '아래|Bottom|下'][i]) + ' %'
                    }
                    value={v}
                    min={i < 2 ? 0 : crop[i - 2] + 2}
                    max={i < 2 ? crop[i + 2] - 2 : 100}
                    set={(n) => {
                      const q: [number, number, number, number] = [...crop]
                      q[i] = n
                      change(q)
                    }}
                  />
                ))}
              </div>
              <button onClick={scan}>{tr('이 오선에서 찾기', 'Scan this staff', 'この五線を読取')}</button>
            </>
          ) : (
            <button
              onClick={() => {
                review(false)
                set([])
              }}
            >
              {tr(
                '범위 다시 조정 · 후보 초기화',
                'Recrop and reset candidates',
                '範囲を再調整・候補をクリア',
              )}
            </button>
          )}
          <canvas
            ref={canvas}
            style={{ width: '100%', height: 'auto', cursor: adding ? 'crosshair' : 'pointer' }}
            aria-label={tr('악보 원본과 후보', 'Score and candidates', '楽譜と候補')}
            onClick={(e) => {
              if (!ready) return
              const el = e.currentTarget,
                box = el.getBoundingClientRect()
              const x = Math.round(((e.clientX - box.left) * el.width) / box.width),
                y = Math.round(((e.clientY - box.top) * el.height) / box.height)
              if (adding || !marks.length) {
                add(x, y)
                return
              }
              const dist = (v: StaffMark) => Math.hypot(v.x - x, v.y - y)
              select(marks.reduce((a, v, i) => (dist(v) < dist(marks[a]) ? i : a), 0))
            }}
          />
          {ready && (
            <>
              {!marks.length && (
                <p role="status">
                  {tr(
                    '읽힌 음표가 없습니다. 원본을 눌러 직접 추가하거나 아래에서 입력하세요.',
                    'No notes detected. Click to add or enter manually below.',
                    '音符がありません。画像で追加、または下で入力。',
                  )}
                </p>
              )}
              <div className="tools">
                <button aria-pressed={adding} onClick={() => mode(!adding)}>
                  + {tr('이미지에서 기호 추가', 'Add on image', '画像で記号追加')}
                </button>
                <button
                  onClick={() =>
                    add(
                      Math.min(image.width - 1, (current?.x ?? 0) + 20),
                      current?.y ?? Math.round(image.height / 2),
                    )
                  }
                >
                  + {tr('다음 기호', 'Next symbol', '次の記号')}
                </button>
              </div>
              {current && (
                <>
                  <Choose
                    name={tr('확인할 기호', 'Symbol', '確認する記号')}
                    value={String(cursor)}
                    set={(i) => select(+i)}
                    items={marks.map((m, i) => [
                      String(i),
                      i +
                        1 +
                        ' · ' +
                        (m.checked ? '✓ ' : '? ') +
                        (m.kind === 'note' ? noteName(m.note) : m.kind === 'rest' ? '𝄽' : '?'),
                    ])}
                  />
                  <div className="fields">
                    <Choose
                      name={tr('종류', 'Kind', '種類')}
                      value={current.kind}
                      set={(v) => update({ kind: v as StaffMark['kind'], checked: false })}
                      items={[
                        ['unknown', tr('미확인', 'Unknown', '未確認')],
                        ['note', tr('음표', 'Note', '音符')],
                        ['rest', tr('쉼표', 'Rest', '休符')],
                      ]}
                    />
                    {current.kind === 'note' && (
                      <Num
                        title={'MIDI · ' + noteName(current.note)}
                        min={0}
                        max={127}
                        value={current.note}
                        set={(v) => update({ note: v, checked: false })}
                      />
                    )}
                    <Num
                      title={tr('박 수', 'Beats', '拍数')}
                      min={0.125}
                      max={32}
                      step={0.125}
                      value={current.beats}
                      set={(v) => update({ beats: v, checked: false })}
                    />
                    <Num
                      title={tr('마디', 'Bar', '小節')}
                      min={1}
                      max={128}
                      value={current.bar + 1}
                      set={(v) => update({ bar: v - 1, checked: false })}
                    />
                    <Num
                      title={tr('성부', 'Part', '声部')}
                      min={1}
                      max={64}
                      value={current.part + 1}
                      set={(v) => update({ part: v - 1, checked: false })}
                    />
                    <Num
                      title="Y"
                      value={current.y}
                      min={0}
                      max={image.height}
                      set={(y) => update({ y, checked: false })}
                    />
                    <Num
                      title="X"
                      value={current.x}
                      min={0}
                      max={image.width}
                      set={(x) => update({ x, checked: false })}
                    />
                  </div>
                  <div className="tools">
                    <button
                      disabled={current.kind === 'unknown'}
                      onClick={() => {
                        update({ checked: true })
                        const next = marks.findIndex((m, i) => i !== cursor && !m.checked)
                        if (next >= 0) select(next)
                      }}
                    >
                      {tr('확인하고 다음', 'Confirm and next', '確認して次へ')}
                    </button>
                    <button
                      onClick={() => {
                        check(false)
                        set(marks.filter((_, i) => i !== cursor))
                        select(Math.max(0, cursor - 1))
                      }}
                    >
                      {tr('후보 제거', 'Remove candidate', '候補削除')}
                    </button>
                  </div>
                </>
              )}
              <div className="fields">
                <Num
                  title={tr('한 마디 박 수', 'Beats per bar', '一小節の拍数')}
                  min={1}
                  max={32}
                  value={meter}
                  set={(m) => {
                    check(false)
                    count(m)
                  }}
                />
                <Num
                  title={tr('조표 ♭− / ♯+', 'Key ♭− / ♯+', '調号 ♭− / ♯+')}
                  min={-6}
                  max={6}
                  value={key}
                  set={(v) => {
                    alter(v)
                    check(false)
                  }}
                />
              </div>
              <small>
                {tr(
                  '임시표와 조표가 적용된 실제 음높이를 MIDI 번호로 지정하세요.',
                  'Enter sounding pitch including key and accidentals.',
                  '調号・臨時記号を含む実音をMIDI番号で指定。',
                )}
              </small>
              {grouped.map((row) => (
                <button key={row.part + '/' + row.bar} onClick={() => focusBar(row.part, row.bar)}>
                  #{row.part + 1} · {row.bar + 1}
                  {tr('마디', 'bar', '小節')} · {+row.beats.toFixed(3)}/{meter}{' '}
                  {row.off ? '⚠' : row.review ? '?' : '✓'}
                  {!marks.some((x) => x.part === row.part && x.bar === row.bar) &&
                    ' + ' + tr('빠진 마디', 'Missing bar', '欠落小節')}
                </button>
              ))}
              {Array.from(new Set(marks.map((x) => x.part)))
                .filter((part) => !marks.some((x) => x.part === part && x.kind === 'note'))
                .map((part) => (
                  <small key={part}>
                    #{part + 1} ·{' '}
                    {tr(
                      '성부마다 음표가 하나 이상 필요합니다.',
                      'Each voice needs at least one note.',
                      '各声部に音符が一つ以上必要です。',
                    )}
                  </small>
                ))}
              <Check
                title={tr(
                  '조표·쉼표와 빠진 기호 확인',
                  'Key, rests and missing symbols verified',
                  '調号・休符・欠落を確認',
                )}
                value={ok}
                set={check}
              />
              {checked ? (
                <div className="tools">
                  {checked.parts.map((part, i) => (
                    <button key={i} onClick={() => preview(i)}>
                      ▶ {part.name}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      c.draft = checked
                      edit(checked)
                    }}
                  >
                    {tr('악보 편집으로', 'Edit score', '楽譜編集')}
                  </button>
                </div>
              ) : (
                <small>
                  {tr(
                    '마디별 박 수와 모든 기호를 확인하면 들을 수 있습니다.',
                    'Verify every symbol and bar total to listen.',
                    'すべての記号と小節の拍数を確認すると再生可能。',
                  )}
                </small>
              )}
            </>
          )}
        </>
      )}
      <button onClick={manual}>{tr('직접 입력', 'Enter manually', '手入力')}</button>
      <SheetInput p={p} choose={edit} />
      {sheet && (
        <ScoreEditor
          s={s}
          initial={sheet}
          keep={(x) => {
            c.draft = x
            edit(x)
          }}
        />
      )}
    </>
  )
}
const diffLabel: Record<AuditField, string> = {
  notes: '음 수·추가·누락|Notes and gaps|音数・追加・欠落',
  pitch: '높이|Pitch|音高',
  start: '시작|Start|開始',
  duration: '길이|Duration|長さ',
  text: '가사|Lyrics|歌詞',
  hold: '늘임표|Fermata|フェルマータ',
  ornament: '꾸밈음|Ornaments|装飾音',
  chord: '코드|Chord|コード',
  tempo: '템포|Tempo|テンポ',
  bars: '마디·쉼|Bars and rests|小節・休符',
  meter: '박자|Meter|拍子',
  key: '조표|Key|調号',
  accent: '강세|Accent|アクセント',
  sync: '음원 정렬|Audio alignment|音源同期',
}
function Audit(p: ToolProps) {
  const { s } = p,
    { song, c } = context(p)
  const [sheet, open] = useState(c.draft ?? song.sheet)
  const [result, set] = useState<{
    name: string
    ext: string
    type: string
    file?: Uint8Array
    compared?: Sheet
    pages?: string[]
    print?: string
  }>()
  const [busy, wait] = useState(false),
    [limit, more] = useState(60)
  const revision = useRef(0)
  const choose = (x: Sheet) => {
    revision.current++
    wait(false)
    set(undefined)
    open(x)
    more(60)
  }
  const compare = async (xml: boolean, file?: File) => {
    if (!sheet) return
    const version = ++revision.current
    set(undefined)
    more(60)
    wait(true)
    try {
      const payload = file
        ? { returned: await scoreFile(file, s.prefs.bpm), exported: undefined }
        : scoreAudit(sheet, xml)
      if (version !== revision.current) return
      set({
        name: file?.name ?? (xml ? 'MusicXML' : 'MIDI'),
        type: xml ? 'application/vnd.recordare.musicxml+xml' : 'audio/midi',
        ext: xml ? '.musicxml' : '.mid',
        file: payload.exported,
        compared: payload.returned,
      })
    } finally {
      if (version === revision.current) wait(false)
    }
  }
  const print = async () => {
    if (!sheet) return
    const version = ++revision.current
    set(undefined)
    more(60)
    wait(true)
    try {
      const file = await printedScore(sheet)
      if (version !== revision.current) return
      set({
        name: tr('인쇄본', 'Print', '印刷'),
        file: file.exported,
        ext: '.html',
        type: 'text/html',
        pages: file.pages,
        print: file.count + ' ♪ · ' + file.lyrics + ' ' + tr('가사 기호', 'lyric symbols', '歌詞記号'),
      })
    } finally {
      if (version === revision.current) wait(false)
    }
  }
  const diff = useMemo(
    () => (sheet && result?.compared ? scoreDiff(sheet, result.compared) : []),
    [sheet, result],
  )
  const stats = (x: Sheet) =>
    x.parts.reduce((n, v) => n + v.notes.length, 0) +
    ' ♪ · ' +
    x.parts.reduce((n, v) => n + v.notes.filter((t) => t.text).length, 0) +
    ' ' +
    tr('가사', 'lyrics', '歌詞') +
    ' · ' +
    +x.tempo[0].bpm.toFixed(2) +
    ' BPM' +
    (x.tempo.length > 1
      ? ' · ' + tr('템포 변경', 'Tempo changes', 'テンポ変更') + ' × ' + (x.tempo.length - 1)
      : '')
  return (
    <>
      <p>
        {tr(
          '파일을 만들고 곧바로 다시 읽어 바뀐 부분을 대조합니다. 오디오 시각과 실제 목소리의 굴곡은 별도입니다.',
          'Generate and reread a file to check changes. Audio mapping and continuous pitch are kept separately.',
          '書き出して読み戻し、変化を確認。音源同期と連続的な音高変化は別管理。',
        )}
      </p>
      {sheet ? (
        <>
          <b>
            {sheet.title} · {stats(sheet)}
          </b>
          <details>
            <summary>{tr('다른 악보', 'Other score', '別の楽譜')}</summary>
            <SheetInput p={p} choose={choose} />
          </details>
          <div className="tool-line">
            <button disabled={busy} onClick={() => void compare(true).catch(s.error)}>
              MusicXML
            </button>
            <small>
              {tr(
                '음표·쉼·가사·꾸밈음·늘임표·템포',
                'Notes, rests, lyrics, grace notes, fermatas, tempo',
                '音符、休符、歌詞、装飾音、フェルマータ、テンポ',
              )}
            </small>
          </div>
          <div className="tool-line">
            <button disabled={busy} onClick={() => void compare(false).catch(s.error)}>
              MIDI
            </button>
            <small>
              {tr(
                '길이·공백·가사·템포 · 꾸밈음·늘임표 생략',
                'Timing, gaps, lyrics, tempo. No grace or fermata marks.',
                '長さ、間隔、歌詞、テンポ。装飾音・フェルマータ省略。',
              )}
            </small>
          </div>
          <div className="tool-line">
            <button disabled={busy} onClick={() => void print().catch(s.error)}>
              {tr('인쇄본 만들기', 'Generate print copy', '印刷版を作成')}
            </button>
            <small>
              {tr(
                '음표와 가사 배치를 그림으로 확인합니다. 인쇄본에서는 음악 데이터를 다시 읽을 수 없습니다.',
                'Check notation and lyrics visually. Print pages cannot be reimported as music.',
                '音符と歌詞の配置を目視確認。印刷版を演奏データとしては読込不可。',
              )}
            </small>
          </div>
          <label>
            {tr('저장한 파일과 비교', 'Compare with saved file', '保存ファイルと比較')}
            <input
              type="file"
              accept=".mid,.midi,.xml,.musicxml,.mxl"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void compare(false, f).catch(s.error)
                e.target.value = ''
              }}
            />
          </label>
          {busy && <p role="status">…</p>}
          {result && (
            <div className="tool-line">
              <b>
                {result.name} · {result.compared ? stats(result.compared) : result.print}
              </b>
              {result.compared && (
                <>
                  <p>
                    {tr('바뀐 곳', 'Differences', '差分')} · {diff.length}
                  </p>
                  {diff.slice(0, limit).map((x, i) => (
                    <p key={i}>
                      {x.part != null ? '#' + (x.part + 1) + ' ' : ''}
                      {x.index != null ? '♪' + (x.index + 1) + ' ' : ''}
                      {label(diffLabel[x.what])} · {x.before || '—'} → {x.after || '—'}
                    </p>
                  ))}
                  {diff.length > limit && (
                    <button onClick={() => more(limit + 60)}>+ {diff.length - limit}</button>
                  )}
                </>
              )}
              {result.pages?.map((src, i) => (
                <img style={{ width: '100%', background: 'white' }} key={i} src={src} alt={'#' + (i + 1)} />
              ))}
              {result.file && (
                <button
                  onClick={() =>
                    void saveFile(sheet.title + result.ext, result.file!, result.type).catch(s.error)
                  }
                >
                  ↓ {result.name}
                </button>
              )}
            </div>
          )}
          <details>
            <summary>{tr('악보 고치기', 'Edit score', '楽譜を修正')}</summary>
            <ScoreEditor
              initial={sheet}
              s={s}
              keep={(v) => {
                choose(v)
                c.draft = v
              }}
            />
          </details>
        </>
      ) : (
        <SheetInput p={p} choose={choose} />
      )}
    </>
  )
}
export default function ScanScore(p: ToolProps) {
  return p.id === 'N098' ? <Photo {...p} /> : <Audit {...p} />
}
