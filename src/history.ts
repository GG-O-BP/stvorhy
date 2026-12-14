import { type Song, type Frame, at, midi } from './audio/core.ts'
export interface Note {
  t: number
  text: string
}
export interface Summary {
  id: string
  profile: string
  created: number
  title: string
  seconds: number
  match: number | null
  low: number
  high: number
  notes: Note[]
  goal: string
  offset?: number
  mix?: Record<'guide' | 'backing' | 'student', number>
}
export interface Entry {
  song: Song
  summary: Summary
}
export function score(frames: Frame[], guide?: Frame[], a = 440) {
  let total = 0,
    good = 0,
    low = Infinity,
    high = -Infinity,
    delta = 0
  for (const frame of frames) {
    if (!frame.hz) continue
    const n = midi(frame.hz, a)
    low = Math.min(low, n)
    high = Math.max(high, n)
    const f = at(guide, frame.t)?.hz
    if (!f) continue
    const err = 1200 * Math.log2(frame.hz / f)
    total++
    if (Math.abs(err) <= 50) good++
    delta += Math.abs(err)
  }
  return {
    low,
    high,
    match: total ? Math.round((good / total) * 100) : null,
    error: total ? Math.round(delta / total) : null,
  }
}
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
    update(tx)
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
export const list = async () => (await query<Summary[]>('index')).sort((a, b) => b.created - a.created)
export const read = (id: string) => query<Song>('audio', id)
