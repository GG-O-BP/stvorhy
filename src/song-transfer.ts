import type { Song } from './audio/core.ts'
import { blank, type Book, type Material } from './coach/book.ts'
import { savedTools } from './coach/next/backupScope.ts'
import { checkLinks } from './coach/next/parts.ts'
import type { Session } from './coach/session.ts'
import { retainSubmissions } from './coach/submissions.ts'
import {
  insertSong,
  validateIndex,
  validLibrary,
  validMaterial,
  validSong,
  type ArchiveIndex,
  type PortableSong,
} from './coach/transfer.ts'
import { list, read, readAsset, restoreEntries, undoRestore, type Summary } from './history.ts'
import { readSong, removeSong, type SongInfo, type SongBackground } from './library.ts'
import { withSongCodec } from './song-worker.ts'
import type { Codec } from './song-codec.ts'
import { writeSongFile, type SongFile } from './song-file.ts'

type Progress = (done: number, total: number) => void
function invalid(): never {
  throw Error('STVS')
}

// The title can change. Only the saved lineage ties a take to a library song.
export function relatedTakes(items: SongInfo[], records: Summary[]) {
  const sources = new Set(items.map((x) => x.uid ?? x.id))
  return records.filter((r) => r.profile === items[0].profile && r.source && sources.has(r.source))
}

// Build a positive list. Never export unrelated student notes, settings,
// free practice, or originals reserved for protected profile backups.
export function songBook(b: Book, items: SongInfo[], takes: Summary[]): Book {
  const sources = new Set(items.map((x) => x.uid ?? x.id))
  const belongs = (x: { source: string }) => sources.has(x.source)
  const ids = new Set(takes.map((t) => t.id))
  const recorded = (x: { take: string }) => ids.has(x.take)
  const take = (id?: string) => (id && ids.has(id) ? id : undefined)
  const logs = savedTools(
    b,
    { takes: [...ids], lessons: true, privateNotes: true, audio: true, video: true },
    false,
  )
  return {
    ...blank(),
    entries: logs?.filter((e) => (e.source ? sources.has(e.source) : !!take(e.take))),
    criteria: Object.fromEntries(Object.entries(b.criteria ?? {}).filter(([id]) => sources.has(id))),
    sections: b.sections.filter(belongs),
    holds: b.holds.filter(belongs),
    grids: b.grids?.filter(belongs),
    readings: b.readings?.filter(belongs),
    sheets: b.sheets.filter(belongs),
    tasks: b.tasks.filter(belongs).map((t) => ({
      ...retainSubmissions(t, (id) => ids.has(id)),
      demo: take(t.demo),
      rubric: t.rubric?.map((r) => ({ ...r, example: take(r.example) })),
    })),
    comments: b.comments.filter(recorded),
    marks: b.marks.filter(recorded),
    journal: b.journal?.filter((x) => take(x.take)),
    comps: b.comps?.filter(belongs).map((x) => ({ ...x, cuts: x.cuts.filter(recorded) })),
    voices: b.voices?.filter(recorded).map((x) => ({ ...x, model: take(x.model) })),
    sets: b.sets.filter(recorded).map((x) => ({
      ...x,
      stage: x.stage && { ...x.stage, teacher: take(x.stage.teacher) },
    })),
    pinned: take(b.pinned) ?? '',
  }
}
function attachments(b: Book) {
  return new Set(
    [
      ...b.tasks,
      ...b.tasks.flatMap((t) => (t.clip ? [t.clip] : [])),
      ...b.sheets,
      ...(b.readings ?? []),
      ...b.comments.filter((x) => x.media),
    ].map((x) => x.id),
  )
}
function checkIndex(data: ArchiveIndex) {
  if (data.mode !== '백업' || data.media?.length) invalid()
  validateIndex(data)
  checkLinks(data)
  const allowed = attachments(data.book)
  if (data.assets.length !== allowed.size || data.assets.some(([id]) => !allowed.has(id))) invalid()
  for (const { summary: r } of data.entries) {
    if (
      !r.id ||
      !r.source ||
      r.notes.some((v) => !Number.isFinite(v.t) || typeof v.text !== 'string') ||
      (r.offset != null && !Number.isFinite(r.offset)) ||
      (r.mix &&
        ![
          r.mix.guide,
          r.mix.student,
          r.mix.backing,
          r.mix.reverb ?? 0,
          r.mix.duet ?? 0,
          r.mix.bgv ?? 0,
        ].every((n) => Number.isFinite(n) && n >= 0 && n <= 4))
    )
      invalid()
  }
}
function checkTake(song: Song, source?: string) {
  if (!validSong(song) || !song.student || (song.uid && song.uid !== source)) invalid()
}

function checkBackground(media?: SongBackground) {
  if (media === undefined) return
  if (
    !media ||
    !(media.file instanceof Blob) ||
    !media.file.size ||
    !Number.isFinite(media.start) ||
    (media.image !== undefined && media.image !== true)
  )
    invalid()
  return { file: media.file, start: media.start, image: media.image }
}

export async function exportSongs(
  c: Session,
  items: SongInfo[],
  { lessons, backgrounds }: { lessons: boolean; backgrounds: boolean },
  signal: AbortSignal,
  progress: Progress,
) {
  const profile = c.profile
  if (!items.length || items.some((x) => x.profile !== profile)) invalid()
  const takes = lessons ? relatedTakes(items, await list()) : []
  const book = lessons ? songBook(c.book, items, takes) : blank()
  const total = items.length + takes.length + book.tasks.length
  const current = () => {
    signal.throwIfAborted()
    if (c.profile !== profile) invalid()
  }
  async function* rows() {
    current()
    progress(0, total)
    const data: ArchiveIndex = {
      version: 1,
      mode: '백업',
      book,
      assets: [],
      entries: takes.map((r) => ({ summary: { ...r, profile: '' } })),
    }
    let done = 0
    for (const item of items) {
      current()
      const value = await readSong(item.id, backgrounds)
      checkBackground(value.video)
      if (value.info.profile !== profile || value.info.updated !== item.updated || !validLibrary([value]))
        invalid()
      value.info.profile = ''
      yield value
      progress(++done, total)
    }
    for (const take of takes) {
      current()
      const song = await read(take.id)
      checkTake(song, take.source)
      yield song
      progress(++done, total)
    }
    // Task snapshots may each carry minutes of decoded audio. Keep only
    // their descriptors alongside the book, just like the take summaries.
    for (const id of attachments(book)) {
      current()
      const asset = await readAsset<Material | Blob>(profile, id)
      if (!asset) invalid()
      if (asset instanceof Blob) data.assets.push([id, asset])
      else {
        if (!validMaterial(asset)) invalid()
        const { uid, name, kind, duration } = asset.song
        data.assets.push([id, { song: { uid, name, kind, duration } }])
        yield asset
        progress(++done, total)
      }
    }
    current()
    checkIndex(data)
    yield data
    current()
  }
  return withSongCodec(signal, (codec) =>
    writeSongFile(
      items.map((x) => x.name),
      takes.length,
      rows(),
      signal,
      codec,
    ),
  )
}

// Re-key all local references together. No imported identifier can address
// an existing take, lesson asset, or song, even on repeated imports.
function relink(index: ArchiveIndex, sources: Map<string, string>) {
  const { book: b, entries, assets } = index
  const source = (old: string) => sources.get(old) ?? invalid()
  const ids = new Map<string, string>()
  function id(old: string) {
    if (typeof old !== 'string' || !old) invalid()
    if (!ids.has(old)) ids.set(old, crypto.randomUUID())
    return ids.get(old)!
  }
  const ref = (old?: string) => (old ? ids.get(old) : undefined)
  for (const { summary } of entries) id(summary.id)
  for (const [key] of assets) id(key)
  for (const row of [
    ...b.tasks,
    ...b.sections,
    ...b.comments,
    ...(b.entries ?? []),
    ...b.sets,
    ...(b.voices ?? []),
  ])
    id(row.id)
  for (const { summary: r } of entries) {
    r.id = id(r.id)
    r.source = source(r.source!)
    r.taskId = ref(r.taskId)
    if (r.link) r.link = { ...r.link, source: sources.get(r.link.source) ?? r.source, id: id(r.link.id) }
    // Unvoiced takes use these sentinel values, which JSON writes as null.
    r.low ??= Infinity
    r.high ??= -Infinity
  }
  for (const row of [
    ...b.tasks,
    ...b.sections,
    ...b.holds,
    ...b.sheets,
    ...(b.readings ?? []),
    ...(b.grids ?? []),
    ...(b.comps ?? []),
  ])
    row.source = source(row.source)
  for (const row of [
    ...b.tasks,
    ...b.sections,
    ...b.comments,
    ...b.sheets,
    ...(b.readings ?? []),
    ...b.sets,
    ...(b.voices ?? []),
  ])
    row.id = id(row.id)
  for (const row of [
    ...b.comments,
    ...b.marks,
    ...b.sets,
    ...(b.voices ?? []),
    ...(b.comps ?? []).flatMap((v) => v.cuts),
  ])
    row.take = id(row.take)
  for (const row of b.sets) if (row.stage) row.stage.teacher = ref(row.stage.teacher)
  for (const row of b.voices ?? []) row.model = ref(row.model)
  for (const row of b.journal ?? []) row.take = ref(row.take)
  for (const row of b.comments) row.parent = ref(row.parent)
  for (const sheet of b.sheets) for (const pin of sheet.pins ?? []) pin.task = ref(pin.task)
  for (const t of b.tasks) {
    t.demo = ref(t.demo)
    t.parent = ref(t.parent)
    t.paper = ref(t.paper)
    t.submission = ref(t.submission)
    if (t.clip) t.clip.id = id(t.clip.id)
    for (const row of t.prior ?? []) row.take = id(row.take)
    for (const row of t.rubric ?? []) row.example = ref(row.example)
  }
  for (const e of b.entries ?? []) {
    e.id = id(e.id)
    if (e.source) e.source = source(e.source)
    else if (!ref(e.take)) invalid()
    e.take = ref(e.take)
    e.link = ref(e.link)
    if (e.tool === 'N113' && e.data) e.data = ref(e.data) ?? ''
    if (e.tool === 'E06' && e.data) {
      const batch = JSON.parse(e.data)
      batch.ids = batch.ids.map(ref).filter(Boolean)
      e.data = JSON.stringify(batch)
    }
    if (e.tool === 'K01' && e.data) {
      try {
        const original = JSON.parse(e.data)?.original
        if (typeof original === 'string') e.data = JSON.stringify({ original: ref(original) })
      } catch {
        /* legacy text */
      }
    }
  }
  b.pinned = ref(b.pinned) ?? ''
  b.criteria = Object.fromEntries(Object.entries(b.criteria ?? {}).map(([key, v]) => [source(key), v]))
  for (const row of assets) {
    row[0] = id(row[0])
    if (!(row[1] instanceof Blob)) {
      const task = b.tasks.find((t) => t.id === row[0])
      if (!task) invalid()
      row[1].song.uid = task.source
    }
  }
}

function mergeBook(local: Book, incoming: Book) {
  const next = { ...local }
  // Append only song-bound fields. Preserve current controls and unrelated work.
  for (const key of [
    'sections',
    'holds',
    'grids',
    'readings',
    'sheets',
    'tasks',
    'comments',
    'marks',
    'journal',
    'comps',
    'voices',
    'sets',
    'entries',
  ] as const) {
    const rows = incoming[key]
    if (rows?.length) Object.assign(next, { [key]: [...rows, ...(local[key] ?? [])] })
  }
  next.criteria = { ...local.criteria, ...incoming.criteria }
  next.pinned ||= incoming.pinned
  return next
}

export function importSongs(c: Session, file: SongFile, signal: AbortSignal, progress: Progress) {
  return withSongCodec(signal, (codec) => restoreSongs(c, file, signal, progress, codec))
}
async function restoreSongs(
  c: Session,
  file: SongFile,
  signal: AbortSignal,
  progress: Progress,
  codec: Codec,
) {
  const row = file.reader(signal, codec)
  const profile = c.profile
  const current = () => {
    signal.throwIfAborted()
    if (c.profile !== profile) invalid()
  }
  const total = file.count - 1
  progress(0, total)
  const data = (await row(total)) as ArchiveIndex
  checkIndex(data)
  if (file.takes !== data.entries.length || total !== file.names.length + file.takes + data.book.tasks.length)
    invalid()
  const sources = new Map<string, string>()
  const songs: string[] = [],
    takes: string[] = [],
    assets: string[] = []
  try {
    for (const name of file.names) {
      const item = (await row(songs.length)) as PortableSong & { video?: SongBackground }
      if (!validLibrary([item]) || item.song.name !== name) invalid()
      const source = item.song.uid!
      if (!sources.has(source)) sources.set(source, crypto.randomUUID())
      item.song.uid = sources.get(source)!
      const id = crypto.randomUUID()
      current()
      await insertSong(item, id, profile, checkBackground(item.video))
      songs.push(id)
      progress(songs.length, total)
    }
    const originals = data.entries.map((e) => e.summary.source)
    relink(data, sources)
    for (const { summary } of data.entries) {
      const song = (await row(songs.length + takes.length)) as Song
      checkTake(song, originals[takes.length])
      song.uid = summary.source
      current()
      await restoreEntries(profile, [{ summary, song }], [])
      takes.push(summary.id)
      progress(songs.length + takes.length, total)
    }
    let position = songs.length + takes.length
    for (const [id, info] of data.assets) {
      let asset: Material | Blob = info
      if (!(info instanceof Blob)) {
        asset = (await row(position++)) as Material
        if (
          !validMaterial(asset) ||
          (asset.song.uid && sources.get(asset.song.uid) !== info.song.uid) ||
          asset.song.name !== info.song.name ||
          asset.song.duration !== info.song.duration ||
          asset.song.kind !== info.song.kind
        )
          invalid()
        asset.song.uid = info.song.uid
      }
      current()
      await restoreEntries(profile, [], [[id, asset]])
      assets.push(id)
      progress(position, total)
    }
    current()
    if (position !== total) invalid()
    if (!c.update(mergeBook(c.book, data.book))) throw Error('Storage')
  } catch (error) {
    await Promise.all([undoRestore(profile, takes, assets), ...songs.map(removeSong)])
    throw error
  }
  await c.s.sync()
  return songs
}
