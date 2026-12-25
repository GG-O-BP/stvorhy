import { detector } from './provenance.ts'
import { SR, type GuideMethod, type LyricLanguage, type Song } from './core.ts'
import { analyze, alignOriginal, captureReference, decode, mono, recognizeLyrics, type Status } from './io.ts'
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
  let reference: Song['reference']
  let prepared: Float32Array | undefined
  let offset = 0
  // Only an explicit user choice enables the reference path. A different
  // performance remains a playback-only replacement, even at the same BPM.
  const refine =
    bed && mode === 'swift'
      ? async (guide: Float32Array, backing: Float32Array) => {
          progress({ stage: '반주 타이밍 자동 보정', progress: 0 })
          // decodeAudioData detaches its input. Keep compressed bytes for a
          // second decode after speech, instead of retaining full PCM throughout.
          const encoded = language && bed.data instanceof ArrayBuffer ? bed.data.slice(0) : bed.data
          const result = await alignOriginal(guide, backing, await mono(encoded, signal), signal, progress)
          reference = result.reference
          offset = result.timing?.offset ?? 0
          if (!language || (result.timing && result.timing.rate !== 1)) prepared = result.supplied
          if (!result.timing) warning = '타이밍을 확인할 수 없어 반주와 가이드를 그대로 유지했습니다.'
          else if (!result.refined) warning = '반주 타이밍만 맞추고 보컬 정제는 건너뛰었습니다.'
          return result
        }
      : undefined
  const result = await analyze(
    left,
    right,
    mode,
    mode === 'solo' || mode === 'swift' ? -55 : gate,
    signal,
    progress,
    (text) => {
      warning = text
    },
    false,
    serial,
    refine,
  )
  const fallback = warning
  const track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
  // Only the alignment signature survives replacement. Give the scratch
  // track to the matching worker, unlike a backing still used by Studio.
  if (bed && result.backing) reference = await captureReference(result.backing, signal, progress, 'transfer')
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
  const backing = bed ? (prepared ?? (await mono(bed.data, signal))) : result.backing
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
    separated: mode !== 'solo' && !bed,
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
          offset,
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
  return { song, library, warning, offset }
}
export type ImportedSong = Awaited<ReturnType<typeof importSong>>
