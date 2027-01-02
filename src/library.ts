import { SR, type Song, type Track } from './audio/core.ts'

// Library entries are reusable accompaniment and guides. A take, its notes
// and the student's audio remain private to the independent lesson history.
type Calibration = { rate?: number; cents?: number }
// Kept outside Song so recording snapshots and lesson transfers don't
// copy the background. The song-file exporter can include it explicitly.
export type SongBackground = { file: Blob; start: number; image?: true }
export const videoStorageWarning = '곡은 저장했지만 배경 영상은 저장하지 못했습니다.'
export type Original = Calibration & {
  guide?: Float32Array
  duet?: Float32Array
  wetGuide?: Float32Array
  bgv?: Float32Array
  backing?: Float32Array
}
export type SongInfo = Pick<
  Song,
  | 'catalog'
  | 'uid'
  | 'name'
  | 'kind'
  | 'bedName'
  | 'separated'
  | 'lyrics'
  | 'sheet'
  | 'pulse'
  | 'follow'
  | 'groove'
> & {
  id: string
  profile: string
  updated: number
  duration: number
  hasGuide: boolean
  hasReverb?: boolean
  hasDuet?: boolean
  hasBgv?: boolean
  hasBacking: boolean
  mix: { guide: number; duet?: number; backing: number; reverb?: number; bgv?: number }
  offset: number
  tempo: number
  key: number
  backingKey?: number
}

type Audio = {
  guide?: Omit<Track, 'samples'> & { samples: Blob }
  duet?: Audio['guide']
  wetGuide?: Blob
  bgv?: Blob
  backingVocals?: Blob
  backing?: Blob
  reference?: Song['reference']
  original?: Calibration & { guide?: Blob; duet?: Blob; wetGuide?: Blob; bgv?: Blob; backing?: Blob }
}

// An independent database keeps the existing lesson schema usable across
// upgrades. Commit the list entry and its audio in the same transaction.
function transact<T>(
  mode: IDBTransactionMode,
  run: (songs: IDBObjectStore, tracks: IDBObjectStore) => () => T,
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('stvorhy-library', 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('songs', { keyPath: 'id' }).createIndex('profile', 'profile')
      open.result.createObjectStore('tracks')
    }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      let tx: IDBTransaction | undefined
      try {
        tx = db.transaction(['songs', 'tracks'], mode)
        const result = run(tx.objectStore('songs'), tx.objectStore('tracks'))
        tx.oncomplete = () => resolve(result())
        tx.onabort = () => reject(tx?.error)
      } catch (error) {
        tx?.abort()
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}
export async function songList(profile: string) {
  const items = await transact('readonly', (songs) => {
    const request = songs.index('profile').getAll(profile)
    return () => request.result as SongInfo[]
  })
  return items.sort((a, b) => b.updated - a.updated)
}

export function countBackgrounds(items: SongInfo[]) {
  const selected = new Set(items.map((x) => x.id))
  return transact('readonly', (_, tracks) => {
    // PCM lives under string keys. Only read the compound attachment keys.
    const keys = tracks.getAllKeys(IDBKeyRange.lowerBound([]))
    return () =>
      keys.result.filter(
        (k) => Array.isArray(k) && k[1] === 'video' && typeof k[0] === 'string' && selected.has(k[0]),
      ).length
  })
}

const blob = (samples: Float32Array) => new Blob([samples as Float32Array<ArrayBuffer>])
const pcm = async (data: Blob) => new Float32Array(await data.arrayBuffer())

export function saveSong(
  info: SongInfo,
  audio?: Pick<Song, 'guide' | 'duet' | 'wetGuide' | 'bgv' | 'backing' | 'reference' | 'backingVocals'>,
  original?: Original,
  restore?: { video?: SongBackground },
) {
  return transact('readwrite', (songs, tracks) => {
    // Keep large PCM buffers out of the list. Editing cues, names or the
    // mixer only updates the small record, without copying minutes of audio.
    if (audio) {
      // A backing-only correction leaves the guide unchanged. Reuse its
      // Blob identity in the same structured clone, including on readback.
      const guide = audio.guide && { ...audio.guide, samples: blob(audio.guide.samples) }
      const duet = audio.duet && { ...audio.duet, samples: blob(audio.duet.samples) }
      const wetGuide = audio.wetGuide && blob(audio.wetGuide)
      const bgv = audio.bgv && blob(audio.bgv)
      const backing = audio.backing && blob(audio.backing)
      const data: Audio = {
        guide,
        duet,
        wetGuide,
        bgv,
        backing,
        backingVocals: audio.backingVocals && blob(audio.backingVocals),
        reference: audio.reference,
        original: original && {
          rate: original.rate,
          cents: original.cents,
          guide:
            original.guide === audio.guide?.samples ? guide?.samples : original.guide && blob(original.guide),
          duet: original.duet === audio.duet?.samples ? duet?.samples : original.duet && blob(original.duet),
          wetGuide:
            original.wetGuide === audio.wetGuide ? wetGuide : original.wetGuide && blob(original.wetGuide),
          bgv: original.bgv === audio.bgv ? bgv : original.bgv && blob(original.bgv),
          backing: original.backing === audio.backing ? backing : original.backing && blob(original.backing),
        },
      }
      if (restore) {
        tracks.add(data, info.id)
        if (restore.video) tracks.add(restore.video, [info.id, 'video'])
        songs.add(info)
      } else {
        tracks.put(data, info.id)
        songs.put(info)
      }
    } else {
      const existing = songs.getKey(info.id)
      existing.onsuccess = () => {
        if (existing.result != null) songs.put(info)
        else songs.transaction.abort()
      }
    }
    return () => {}
  })
}
export function songGuide(item: SongInfo) {
  return transact('readonly', (songs, tracks) => {
    const entry = songs.get(item.id),
      data = tracks.get(item.id)
    return () =>
      entry.result?.profile === item.profile && entry.result?.updated === item.updated
        ? (data.result as Audio | undefined)?.guide?.frames
        : undefined
  })
}
function savedAudio(item: SongInfo) {
  return transact('readonly', (songs, tracks) => {
    const entry = songs.get(item.id),
      data = tracks.get(item.id)
    return () =>
      entry.result?.profile === item.profile && entry.result?.updated === item.updated
        ? (data.result as Audio)
        : undefined
  })
}

// The library exports original Float32 samples at unity gain. Sum in blocks
// so a long song never needs three complete decoded arrays on a phone.
async function sumTracks(first: Blob, second: Blob) {
  const common = Math.min(first.size, second.size)
  const parts: Blob[] = []
  for (let i = 0; i < common; i += 1024 * 1024) {
    const end = Math.min(i + 1024 * 1024, common)
    const [a, b] = await Promise.all([pcm(first.slice(i, end)), pcm(second.slice(i, end))])
    for (let j = 0; j < a.length; j++) a[j] += b[j]
    parts.push(blob(a))
  }
  parts.push((first.size > second.size ? first : second).slice(common))
  return new Blob(parts)
}

export async function originalAudio(item: SongInfo, track: 'guide' | 'wetGuide' | 'backing') {
  const audio = await savedAudio(item)
  const samples = audio?.original?.[track] ?? (track === 'guide' ? audio?.guide?.samples : audio?.[track])
  if (!samples?.size) throw Error('저장한 곡의 오디오를 찾을 수 없습니다.')
  if (track !== 'backing' && item.hasDuet) {
    const duet = audio?.original?.duet ?? audio?.duet?.samples
    if (!duet?.size) throw Error('저장한 곡의 오디오를 찾을 수 없습니다.')
    return sumTracks(samples, duet)
  }
  if (track === 'backing' && item.hasBgv) {
    const bgv = audio?.original?.bgv ?? audio?.bgv
    if (!bgv?.size) throw Error('저장한 곡의 오디오를 찾을 수 없습니다.')
    return sumTracks(samples, bgv)
  }
  return samples
}

export async function previewSong(item: SongInfo, guideRange?: [number, number]) {
  const audio = await savedAudio(item)
  if (guideRange) {
    const guide = audio?.guide
    if (!guide) throw Error('저장된 가이드를 확인하세요.')
    const [from, to] = guideRange.map((t) => Math.max(0, Math.round((t - guide.start) * SR)) * 4)
    const clip = guide.samples.slice(from, to)
    if (!clip.size) throw Error('가이드 구간을 확인하세요.')
    return pcm(audio?.duet ? await sumTracks(clip, audio.duet.samples.slice(from, to)) : clip)
  }
  if (audio?.backing && audio.bgv) return pcm(await sumTracks(audio.backing, audio.bgv))
  const samples = audio?.backing ?? audio?.guide?.samples
  if (!samples) throw Error('미리 들을 곡을 다시 선택하세요.')
  return pcm(samples)
}
// Commit separately so a large movie cannot roll back the audio. A mixer
// edit or a new render can replace the PCM without rewriting the video.
// Keep the existing key for compatibility with previously imported movies.
export function saveSongBackground(id: string, video?: SongBackground) {
  return transact('readwrite', (songs, tracks) => {
    const entry = songs.getKey(id)
    entry.onsuccess = () => {
      if (entry.result == null) songs.transaction.abort()
      else if (video) tracks.put(video, [id, 'video'])
      else tracks.delete([id, 'video'])
    }
    return () => true
  }).catch(() => false)
}

export async function readSong(id: string, includeVideo = false) {
  const [info, audio, video] = await transact('readonly', (songs, tracks) => {
    const entry = songs.get(id),
      data = tracks.get(id),
      movie = includeVideo ? tracks.get([id, 'video']) : undefined
    return () =>
      [entry.result as SongInfo, data.result as Audio, movie?.result as SongBackground | undefined] as const
  })
  if (
    !info ||
    !audio ||
    info.hasGuide !== !!audio.guide ||
    info.hasBacking !== !!audio.backing ||
    !!info.hasReverb !== !!audio.wetGuide ||
    !!info.hasDuet !== !!audio.duet ||
    (audio.duet &&
      (audio.duet.samples.size !== audio.guide?.samples.size || audio.duet.start !== audio.guide.start)) ||
    !!info.hasBgv !== !!audio.bgv ||
    (audio.bgv && audio.bgv.size !== audio.guide?.samples.size) ||
    (audio.wetGuide && audio.wetGuide.size !== audio.guide?.samples.size)
  )
    throw Error('저장한 곡의 오디오를 찾을 수 없습니다.')
  const song: Song = {
    catalog: info.catalog,
    uid: info.uid ?? info.id,
    name: info.name,
    kind: info.kind,
    duration: info.duration,
    bedName: info.bedName,
    separated: info.separated,
    reference: audio.reference,
    lyrics: info.lyrics,
    sheet: info.sheet,
    pulse: info.pulse,
    groove: info.groove,
    follow: info.follow,
    guide: audio.guide && { ...audio.guide, samples: await pcm(audio.guide.samples) },
    duet: audio.duet && { ...audio.duet, samples: await pcm(audio.duet.samples) },
    wetGuide: audio.wetGuide && (await pcm(audio.wetGuide)),
    bgv: audio.bgv && (await pcm(audio.bgv)),
    backing: audio.backing && (await pcm(audio.backing)),
    backingVocals: audio.backingVocals && (await pcm(audio.backingVocals)),
  }
  const original = audio.original && {
    rate: audio.original.rate,
    cents: audio.original.cents,
    guide:
      audio.original.guide === audio.guide?.samples
        ? song.guide?.samples
        : audio.original.guide && (await pcm(audio.original.guide)),
    duet:
      audio.original.duet === audio.duet?.samples
        ? song.duet?.samples
        : audio.original.duet && (await pcm(audio.original.duet)),
    wetGuide:
      audio.original.wetGuide === audio.wetGuide
        ? song.wetGuide
        : audio.original.wetGuide && (await pcm(audio.original.wetGuide)),
    bgv: audio.original.bgv === audio.bgv ? song.bgv : audio.original.bgv && (await pcm(audio.original.bgv)),
    backing:
      audio.original.backing === audio.backing
        ? song.backing
        : audio.original.backing && (await pcm(audio.original.backing)),
  }
  return { info, song, original, ...(video && { video }) }
}
export function removeSong(id: string) {
  return transact('readwrite', (songs, tracks) => {
    tracks.delete(id)
    tracks.delete([id, 'video'])
    songs.delete(id)
    return () => {}
  })
}

export function songDuration(song: Song) {
  // An imported student recording may be longer than the guide.
  return (song.guide?.samples.length ?? song.backing?.length ?? 0) / SR
}
