import { type Song, type Segment } from './audio/core.ts'
export interface Note {
  marked?: boolean
  t: number
  text: string
}
export interface Summary {
  alias?: string
  folder?: string
  link?: import('./coach/chain.ts').Link
  id: string
  profile: string
  created: number
  title: string
  voicedSeconds?: number
  seconds: number
  match: number | null
  low: number
  high: number
  notes: Note[]
  goal: string
  coverage?: number | null
  observation?: import('./coach/performance.ts').Observation
  source?: string
  kind?: Song['kind']
  role?: '강사 시범' | '낭독' | '실전' | '수강생' | '화음' | '더블링'
  conditions?: {
    key: number
    backingKey?: number
    bed?: string | false
    sourceBed?: string | false
    span?: number
    rate?: number
    cents?: number
    input?: import('./coach/criteria.ts').InputSetup
    criteria?: import('./coach/criteria.ts').Criteria
    tempo: number
    gate: number
    latency: number
    device: string
    a4: number
    bpm: number
    checked: boolean
    mixed?: boolean
    plan?: 'A' | 'B'
    support?: '가이드' | '시범 뒤' | '반주만' | '무반주'
    instruction?: string
    speech?: import('./coach/acoustics.ts').Speech
    aid?: string
    part?: string
    layer?: string
    mixLevel?: number
    range: Segment
    guide: number
    backing: number
    freeTime: boolean
    intent: string
  }
  taskId?: string
  edits?: import('./coach/analysis.ts').Edit[]
  offset?: number
  mix?: Record<'guide' | 'backing' | 'student', number>
}
export interface Entry {
  song: Song
  summary: Summary
}
export { score } from './coach/analysis.ts'
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('stvorhy', 1)
    req.onupgradeneeded = () => {
      for (const key of ['audio', 'index']) req.result.createObjectStore(key)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
async function change(update: (tx: IDBTransaction) => void) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['audio', 'index'], 'readwrite')
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onabort = () => {
      db.close()
      reject(tx.error)
    }
    try {
      update(tx)
    } catch (error) {
      // A synchronous clone failure must not commit the first half of a take.
      tx.abort()
      reject(error)
    }
  })
}
export function persist(entry: Entry) {
  return change((tx) => {
    tx.objectStore('index').put(entry.summary, entry.summary.id)
    tx.objectStore('audio').put(entry.song, entry.summary.id)
  })
}
export function annotate(summary: Summary) {
  return change((tx) => tx.objectStore('index').put(summary, summary.id))
}
export function remove(id: string) {
  return change((tx) => {
    for (const key of ['audio', 'index']) tx.objectStore(key).delete(id)
  })
}
async function query<T>(store: string, id?: string) {
  const db = await open()
  return new Promise<T>((ok, fail) => {
    const s = db.transaction(store).objectStore(store)
    const r = id ? s.get(id) : s.getAll()
    r.onsuccess = () => {
      db.close()
      ok(r.result)
    }
    r.onerror = () => {
      db.close()
      fail(r.error)
    }
  })
}
// Older index rows have no kind. Resolve ambiguous default titles once,
// without rewriting any audio, profile, or backup data.
const legacyKinds = new Map<string, string>()
export async function list() {
  const entries = await query<Summary[]>('index')
  for (const r of entries) {
    if (r.kind || r.title !== '자유 연습') continue
    if (!legacyKinds.has(r.id)) {
      const song = await read(r.id).catch(() => undefined)
      if (song) legacyKinds.set(r.id, song.kind)
    }
    r.kind = legacyKinds.get(r.id)
  }
  return entries.sort((a, b) => b.created - a.created)
}
export const read = (id: string) => query<Song>('audio', id)

// Media and assignment snapshots have their own namespace, outside the list of takes.
export const assetKey = (profile: string, id: string) => 'coach/' + encodeURIComponent(profile) + '/' + id
export const readAsset = <T>(profile: string, id: string) => query<T>('audio', assetKey(profile, id))
// A single read transaction, with just one decoded audio chunk in flight.
// Callers can consume each block directly into its destination in sample order.
export async function visitAssets(
  profile: string,
  ids: string[],
  visit: (id: string, value: unknown) => void,
) {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('audio')
      const store = tx.objectStore('audio')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      let i = 0
      function next() {
        if (i === ids.length) return
        const id = ids[i++]
        const request = store.get(assetKey(profile, id))
        request.onsuccess = () => {
          try {
            visit(id, request.result)
            next()
          } catch (error) {
            tx.abort()
            reject(error)
          }
        }
      }
      next()
    })
  } finally {
    db.close()
  }
}

export const putAsset = (profile: string, id: string, data: unknown) => putAssets(profile, [[id, data]])
export const putAssets = (profile: string, entries: [string, unknown][]) =>
  change((tx) => {
    const store = tx.objectStore('audio')
    for (const [id, data] of entries) {
      const key = assetKey(profile, id)
      if (data == null) store.delete(key)
      else store.put(data, key)
    }
  })
// Limit the range to exactly one recovery directory in this profile.
export function discardRecovery(profile: string, id: string) {
  if (!/^recover\/[^/]+\/$/.test(id)) return Promise.resolve()
  const prefix = assetKey(profile, id)
  return change((tx) => tx.objectStore('audio').delete(IDBKeyRange.bound(prefix, prefix + '\uffff')))
}
export async function assetKeys(profile: string, start = '') {
  const db = await open(),
    prefix = assetKey(profile, '')
  return new Promise<string[]>((resolve, reject) => {
    const req = db
      .transaction('audio')
      .objectStore('audio')
      .getAllKeys(IDBKeyRange.bound(prefix + start, prefix + start + '\uffff'))
    req.onsuccess = () => {
      db.close()
      resolve(req.result.map((v) => String(v).slice(prefix.length)))
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}
// Only keys are listed so opening a class does not decode past film data.
export async function lessonFilms(profile: string) {
  const db = await open(),
    prefix = assetKey(profile, 'class-film/')
  return new Promise<string[]>((ok, fail) => {
    const r = db
      .transaction('audio')
      .objectStore('audio')
      .getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))
    r.onsuccess = () => {
      db.close()
      ok(r.result.map((k) => String(k).slice(assetKey(profile, '').length)).reverse())
    }
    r.onerror = () => {
      db.close()
      fail(r.error)
    }
  })
}
// Only the new UUIDs allocated by a pending restore can reach this rollback.
export function undoRestore(profile: string, entries: string[], assets: string[]) {
  return change((tx) => {
    for (const id of entries) {
      tx.objectStore('index').delete(id)
      tx.objectStore('audio').delete(id)
    }
    for (const id of assets) tx.objectStore('audio').delete(assetKey(profile, id))
  })
}
export function restoreEntries(profile: string, entries: Entry[], assets: [string, unknown][]) {
  return change((tx) => {
    for (const { summary, song } of entries) {
      tx.objectStore('index').add({ ...summary, profile }, summary.id)
      tx.objectStore('audio').add(song, summary.id)
    }
    for (const [id, data] of assets) tx.objectStore('audio').add(data, assetKey(profile, id))
  })
}
