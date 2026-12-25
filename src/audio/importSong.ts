import { detector } from './provenance.ts'
import { SR, type GuideMethod, type LyricLanguage, type Song } from './core.ts'
import { analyze, captureReference, decode, mono, recognizeLyrics, type Status } from './io.ts'
import { saveSong } from '../library.ts'

export const pendingSong = 'stvorhy-pending-song'
export type SongRequest = {
  data: ArrayBuffer | File
  title: string
  bed?: { data: ArrayBuffer | File; title: string }
  mode: GuideMethod
  language?: LyricLanguage
  gate: number
  profile: string
}

// Keep all passes together. In Android's service this also commits the library
// entry, even when Chromium has frozen the Activity's JavaScript event loop.
export async function importSong(
  { data, title, bed, mode, language, gate, profile }: SongRequest,
  signal: AbortSignal,
  progress: (status: Status) => void,
  commit = false,
  serial = false,
) {
  const { left, right } = await decode(data, signal)
  let warning = ''
  const result = await analyze(
    left,
    right,
    mode,
    mode === 'solo' ? -55 : gate,
    signal,
    progress,
    (text) => {
      warning = text
    },
    false,
    serial,
  )
  const fallback = warning
  const track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
  // Only the alignment signature survives replacement. Give the scratch
  // track to the matching worker, unlike a backing still used by Studio.
  const reference =
    bed && result.backing ? await captureReference(result.backing, signal, progress, 'transfer') : undefined
  let lyrics: Song['lyrics']
  if (language) {
    try {
      lyrics = await recognizeLyrics(track.samples, language, signal, progress)
    } catch (e) {
      warning = e instanceof Error ? e.message : String(e)
    }
  }
  signal.throwIfAborted()
  // Keep the second track encoded until both speech workers have exited.
  if (bed) progress({ stage: '반주 준비', progress: 0 })
  const backing = bed ? await mono(bed.data, signal) : result.backing
  signal.throwIfAborted()
  const song: Song = {
    uid: crypto.randomUUID(),
    name: title,
    kind: data instanceof File ? '내 파일' : 'YouTube',
    duration: track.samples.length / SR,
    guide: { ...track, engine: detector(result.engine), selected: mode, fallback: fallback || undefined },
    backingVocals: bed ? undefined : result.backingVocals,
    lyrics,
    backing,
    reference,
    separated: (mode === 'split' || mode === 'rmvpe' || mode === 'fcpe' || mode === 'mftfa') && !bed,
    bedName:
      bed?.data instanceof File ? bed.data.name : (bed?.title ?? (backing ? '분리한 반주' : undefined)),
  }
  let library: { id: string; state: 'saved' | 'failed' } | undefined
  if (commit) {
    const id = crypto.randomUUID()
    progress({ stage: '곡 보관함에 저장 중', progress: 0 })
    try {
      await saveSong(
        {
          id,
          profile,
          updated: Date.now(),
          uid: song.uid,
          name: title,
          kind: song.kind,
          duration: song.duration,
          lyrics,
          separated: song.separated,
          bedName: song.bedName,
          hasGuide: true,
          hasBacking: !!backing,
          mix: { guide: backing ? 0 : 0.65, backing: 0.85 },
          offset: 0,
          tempo: 1,
          key: 0,
          backingKey: 0,
        },
        song,
      )
      library = { id, state: 'saved' }
      try {
        localStorage.setItem(pendingSong, JSON.stringify(id))
      } catch {
        /* The library transaction already committed. */
      }
    } catch {
      library = { id, state: 'failed' }
      warning = '곡을 저장하지 못했습니다. 저장 공간과 권한을 확인한 뒤 곡 보관함에서 다시 저장하세요.'
    }
  }
  return { song, library, warning }
}
export type ImportedSong = Awaited<ReturnType<typeof importSong>>
