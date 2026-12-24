import { exportXml, xmlSheet, exportMidi, midiSheet, barPositions, type Sheet } from '../score.ts'
export type AuditField =
  | 'notes'
  | 'pitch'
  | 'start'
  | 'duration'
  | 'text'
  | 'hold'
  | 'ornament'
  | 'chord'
  | 'tempo'
  | 'bars'
  | 'meter'
  | 'key'
  | 'accent'
  | 'sync'
export type Difference = { part?: number; index?: number; what: AuditField; before: string; after: string }
// Both voices are monophonic and sorted. Match an insertion or deletion
// at the next unchanged pitch and onset, even if several marks are missing.
function hasLater(
  notes: Sheet['parts'][number]['notes'],
  lo: number,
  ref: Sheet['parts'][number]['notes'][number],
) {
  let hi = notes.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (notes[mid].start < ref.start - 0.01) lo = mid + 1
    else hi = mid
  }
  while (lo < notes.length && notes[lo].start <= ref.start + 0.01) {
    if (notes[lo].note === ref.note) return true
    lo++
  }
  return false
}
export function scoreDiff(a: Sheet, b: Sheet) {
  const list: Difference[] = []
  const compare = (what: AuditField, old: unknown, now: unknown, part?: number, index?: number) => {
    const before = String(old ?? ''),
      after = String(now ?? '')
    if (before !== after) list.push({ what, before, after, part, index })
  }
  const q = (v: number) => Math.round(v * 1e6) / 1e6
  const tempo = (s: Sheet) => s.tempo.map((t) => q(t.at) + '@' + +t.bpm.toFixed(3))
  compare('tempo', tempo(a), tempo(b))
  compare('bars', barPositions(a).map(q), barPositions(b).map(q))
  compare('meter', [a.meter, JSON.stringify(a.changes ?? [])], [b.meter, JSON.stringify(b.changes ?? [])])
  compare('key', [a.fifths ?? 0, !!a.minor], [b.fifths ?? 0, !!b.minor])
  const sync = (s: Sheet) =>
    (s.sync ?? [])
      .map((x) => q(x.beat) + '@' + q(x.time) + (x.locked ? ' ✓' : ''))
      .concat((s.omitted ?? []).map((i) => '↷ ' + (i + 1)))
  compare('sync', sync(a), sync(b))
  for (let part = 0; part < Math.max(a.parts.length, b.parts.length); part++) {
    const old = a.parts[part]?.notes ?? [],
      now = b.parts[part]?.notes ?? []
    compare('notes', old.length, now.length, part)
    let i = 0,
      j = 0
    while (i < old.length || j < now.length) {
      const x = old[i],
        y = now[j]
      const gap = !x || (!!y && x.start > y.start + 0.01 && hasLater(now, j + 1, x))
      const drop = !y || (!!x && y.start > x.start + 0.01 && hasLater(old, i + 1, y))
      if (gap || drop) {
        const row = gap ? y : x
        const val = row.note + ' @ ' + row.start + ' ' + (row.text ?? '')
        compare('notes', drop ? val : '', gap ? val : '', part, gap ? j : i)
        if (gap) j++
        else i++
        continue
      }
      compare('pitch', x.note, y.note, part, i)
      compare('start', q(x.start), q(y.start), part, i)
      compare('duration', q(x.end - x.start), q(y.end - y.start), part, i)
      compare('text', x.text, y.text, part, i)
      compare('hold', !!x.hold, !!y.hold, part, i)
      compare('ornament', x.grace ?? [], y.grace ?? [], part, i)
      compare('chord', x.chord, y.chord, part, i)
      compare('accent', !!x.accent, !!y.accent, part, i)
      i++
      j++
    }
  }
  return list
}
export function scoreAudit(sheet: Sheet, xml: boolean) {
  const exported = xml ? new TextEncoder().encode(exportXml(sheet)) : exportMidi(sheet)
  const returned = xml
    ? xmlSheet(new TextDecoder().decode(exported), sheet.title, sheet.tempo[0].bpm)
    : midiSheet(exported, sheet.title)
  return { returned, exported, diff: scoreDiff(sheet, returned) }
}
// SVGs are inert <img> sources. Only the app's escaped, regenerated XML reaches the engraver.
export async function printedScore(sheet: Sheet) {
  const [{ default: create }, { VerovioToolkit }] = await Promise.all([
    import('verovio/wasm'),
    import('verovio/esm'),
  ])
  const engine = new VerovioToolkit(await create())
  try {
    engine.setOptions({
      inputFrom: 'musicxml',
      breaks: 'auto',
      header: 'auto',
      footer: 'auto',
      svgViewBox: true,
    })
    if (!engine.loadData(exportXml(sheet))) throw Error('MusicXML')
    const pages: string[] = []
    let count = 0,
      lyrics = 0
    const length = engine.getPageCount()
    if (length < 1 || length > 300) throw Error('1–300')
    for (let i = 1; i <= length; i++) {
      const svg = engine.renderToSVG(i)
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      if (doc.documentElement.localName !== 'svg') throw Error('SVG')
      count += doc.querySelectorAll('g.note').length
      lyrics += doc.querySelectorAll('g.syl').length
      pages.push('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    }
    const html =
      '<!doctype html><meta charset="utf-8"><title>Stvorhy</title><style>@page{size:A4;margin:0}body{margin:0}img{width:100%;max-height:100vh;display:block;break-after:page}img:last-child{break-after:auto}</style>' +
      pages.map((v, i) => '<img alt="' + (i + 1) + '" src="' + v + '">').join('')
    return { pages, count, lyrics, exported: new TextEncoder().encode(html) }
  } finally {
    engine.destroy()
  }
}
