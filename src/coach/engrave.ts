import { exportXml, type Sheet } from './score.ts'

// Render only the current staff and measure window. Never pass an imported
// XML document directly into a renderer. exportXml escapes all user strings.
export function measureStart(sheet: Sheet, cursor: number, bars: number) {
  const span = (sheet.meter[0] * 4) / sheet.meter[1]
  const bar = Math.floor((sheet.parts[sheet.selected].notes[cursor]?.start ?? 0) / span)
  return span * (bars === 4 ? Math.max(0, bar - 1) : Math.floor(bar / bars) * bars)
}
export function excerpt(sheet: Sheet, from: number, bars: number) {
  const part = sheet.parts[sheet.selected]
  const span = (sheet.meter[0] * 4) / sheet.meter[1],
    to = from + bars * span
  const ids: number[] = []
  const notes = part.notes.flatMap((n, i) => {
    if (n.end <= from || n.start >= to) return []
    ids.push(i)
    return [{ ...n, start: Math.max(0, n.start - from), end: Math.min(to, n.end) - from }]
  })
  const tempo = [
    { at: 0, bpm: sheet.tempo.filter((e) => e.at <= from).at(-1)!.bpm },
    ...sheet.tempo.filter((e) => e.at > from && e.at < to).map((e) => ({ ...e, at: e.at - from })),
  ]
  const xml = exportXml({
    ...sheet,
    barlines: undefined,
    changes: undefined,
    omitted: undefined,
    sync: undefined,
    parts: [{ ...part, name: '', notes }],
    title: '',
    tempo,
    selected: 0,
  })
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const clef =
    sheet.clef ?? (part.notes.reduce((s, n) => s + n.note, 0) / part.notes.length < 58 ? 'bass' : 'treble')
  const clefNode = doc.createElement('clef')
  for (const [field, value] of [
    ['sign', clef === 'bass' ? 'F' : 'G'],
    ['line', clef === 'bass' ? '4' : '2'],
  ]) {
    const fieldNode = doc.createElement(field)
    fieldNode.textContent = value
    clefNode.append(fieldNode)
  }
  doc.querySelector('attributes')!.append(clefNode)
  const positions: number[] = []
  let index = -1
  for (const note of doc.querySelectorAll('note')) {
    const ticks = Number(note.querySelector('duration')?.textContent)
    const labels = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']
    let best = Infinity,
      kind = '',
      dots = 0
    for (const [s, label] of labels.entries())
      for (let d = 0; d <= 2; d++) {
        const err = Math.abs(ticks - (1920 / 2 ** s) * (2 - 2 ** -d))
        if (err < best) {
          best = err
          kind = label
          dots = d
        }
      }
    const type = doc.createElement('type')
    type.textContent = ticks ? kind : 'eighth'
    const before = note.querySelector('notations,lyric')
    note.insertBefore(type, before)
    if (ticks) for (let d = 0; d < dots; d++) note.insertBefore(doc.createElement('dot'), before)
    if (!note.querySelector('pitch')) continue
    if (!note.querySelector('grace,tie[type=stop]')) index++
    positions.push(ids[note.querySelector('grace') ? index + 1 : index])
  }
  return { xml: new XMLSerializer().serializeToString(doc), positions }
}

let modulePromise: ReturnType<typeof verovio> | undefined
async function verovio() {
  const [{ default: create }, { VerovioToolkit }] = await Promise.all([
    import('verovio/wasm'),
    import('verovio/esm'),
  ])
  return new VerovioToolkit(await create())
}

export async function engrave(
  host: HTMLElement,
  xml: string,
  positions: number[],
  reading: boolean,
  live: () => boolean,
) {
  const target = document.createElement('div')
  let notes: Element[]
  if (reading) {
    const engine = await (modulePromise ??= verovio())
    if (!live()) return
    engine.setOptions({
      inputFrom: 'musicxml',
      breaks: 'none',
      header: 'none',
      footer: 'none',
      svgViewBox: true,
      adjustPageHeight: true,
    })
    if (!engine.loadData(xml)) throw Error('Verovio')
    const svg = engine.renderToSVG(1)
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    if (doc.documentElement.localName !== 'svg') throw Error('SVG')
    target.append(document.importNode(doc.documentElement, true))
    notes = Array.from(target.querySelectorAll('g.note'))
    target.dataset.renderer = 'verovio'
  } else {
    const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
    if (!live()) return
    const score = new OpenSheetMusicDisplay(target, {
      autoResize: false,
      backend: 'svg',
      drawingParameters: 'compacttight',
      drawTitle: false,
      drawPartNames: false,
      drawMeasureNumbers: false,
    })
    await score.load(xml)
    if (!live()) return
    host.replaceChildren(target)
    score.render()
    const all = Array.from(target.querySelectorAll('g.vf-stavenote'))
    const xmlNotes = Array.from(
      new DOMParser().parseFromString(xml, 'application/xml').querySelectorAll('note'),
    )
    notes = all.filter((_, i) => !!xmlNotes[i]?.querySelector('pitch'))
    target.dataset.renderer = 'osmd'
  }
  if (!notes.length || notes.length !== positions.length) throw Error('MusicXML')
  notes.forEach((note, i) => note.setAttribute('data-position', String(positions[i])))
  if (live()) host.replaceChildren(target)
}
