import type { Book } from '../book.ts'
import type { Selection } from '../transfer.ts'
import type { Summary } from '../../history.ts'
import type { LogItem } from '../tools/log.ts'

export function toolMedia(e: LogItem, sel: Selection, protectedCopy: boolean) {
  if (!sel.privateNotes) return false
  if (!sel.lessons && /^(?:K0[1-8]|N11[3-9]|N12[012]|N139|N143)$/.test(e.tool)) return false
  if (e.tool === 'K04' && sel.notes === false) return false
  if (e.tool === 'N032' && e.tag === 'key' && !protectedCopy) return false
  if (['N139', 'N143'].includes(e.tool) && !protectedCopy) return false
  if (!e.media) return true
  if (!protectedCopy) return false
  if (e.tool === 'N103' || e.tool === 'N139') return sel.lessons
  if (e.tool === 'N122') return sel.audio && sel.video && sel.lessons
  if (e.tool === 'N143') return sel.video && sel.lessons
  return ['I07', 'I08', 'K07'].includes(e.tool) ? sel.video : sel.audio
}
export function savedTools(book: Book, sel: Selection, protectedCopy: boolean) {
  if (!sel.privateNotes) return
  const takes = new Set(sel.takes)
  const rows = book.entries?.filter((e) => (!e.take || takes.has(e.take)) && toolMedia(e, sel, protectedCopy))
  if (!rows) return
  const byId = new Map(rows.map((e) => [e.id, e]))
  // Responses may link to a question which links to a video. Include the
  // complete chain or omit it, even when the middle record still exists.
  return rows.filter((e) => {
    if (!['K07', 'N114', 'N143'].includes(e.tool)) return true
    const owner = e.tool === 'N143' ? 'N143' : 'K07'
    let current = e
    const visited = new Set<string>()
    while (current.link) {
      if (visited.has(current.id)) return false
      visited.add(current.id)
      const parent = byId.get(current.link)
      if (!parent || parent.tool !== owner) return false
      current = parent
    }
    return !!current.media && current.tool === owner
  })
}
export function inventory(book: Book, records: Summary[], sel: Selection, protectedCopy: boolean) {
  const items = records.filter((t) => sel.takes.includes(t.id))
  const ids = new Set(items.map((t) => t.id))
  const lessons = sel.lessons ? book.tasks : []
  const papers = sel.lessons ? book.sheets : []
  const tools = savedTools(book, sel, protectedCopy) ?? []
  const clips = lessons
    .filter((t) => t.clip && (t.clip.type === 'video' ? sel.video : sel.audio))
    .map((t) => t.clip!)
  const comments = book.comments.filter(
    (x) => x.media && ids.has(x.take) && (x.media === 'video' ? sel.video : sel.audio),
  )
  const readings = sel.audio && sel.lessons ? (book.readings ?? []) : []
  const files = tools.filter((e) => e.media)
  return {
    items,
    lessons,
    papers,
    tools,
    files,
    clips,
    comments,
    readings,
    count: clips.length + comments.length + readings.length,
  }
}
