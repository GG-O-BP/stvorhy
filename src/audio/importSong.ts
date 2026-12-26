import { detector } from './provenance.ts'
import { SR, type GuideMethod, type LyricLanguage, type Song } from './core.ts'
import { analyze, alignOriginal, captureReference, decode, mono, recognizeLyrics, type Status } from './io.ts'
import { separatorForDevice, separatorNames, type Separator } from './separate.ts'
import { saveSong } from '../library.ts'

export const pendingSong = 'stvorhy-pending-song'
export type SongRequest = {
  separator?: Separator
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
  { data, title, bed, mode, language, gate, profile, separator }: SongRequest,
  signal: AbortSignal,
  progress: (status: Status) => void,
  commit = false,
  serial = false,
) {
  let audio: { left: Float32Array; right?: Float32Array }
  let warning = ''
  let reference: Song['reference']
  let prepared: Float32Array | undefined
  let offset = 0
  // The original backing is the separator in this mode. Finish cancellation
  // before starting any analysis worker. An alignment error ends the import.
  if (mode === 'swift') {
    if (!bed) throw Error('원곡과 동일한 반주 파일을 선택하세요.')
    const mix = await mono(data, signal)
    progress({ stage: '반주 타이밍 자동 보정', progress: 0 })
    // decodeAudioData detaches its input. Keep compressed bytes for a second
    // decode after speech instead of retaining the full PCM throughout.
    const encoded = language && bed.data instanceof ArrayBuffer ? bed.data.slice(0) : bed.data
    const aligned = await alignOriginal(mix, await mono(encoded, signal), signal, progress)
    signal.throwIfAborted()
    reference = aligned.reference
    offset = aligned.timing.offset
    if (!language || aligned.timing.rate !== 1) prepared = aligned.supplied
    audio = { left: aligned.guide }
  } else audio = await decode(data, signal)
  const result = await analyze(
    audio.left,
    audio.right,
    mode === 'swift' ? { mode, separated: true, refined: true } : mode,
    mode === 'solo' || mode === 'swift' ? -55 : gate,
    signal,
    progress,
    (text) => {
      warning = text
    },
    false,
    serial,
    separator,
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
    guide: {
      ...track,
      engine:
        mode === 'swift' || mode === 'solo'
          ? detector(result.engine)
          : detector(result.engine) + ' · ' + separatorNames[separatorForDevice(separator)],
      selected: mode,
      fallback: fallback || undefined,
    },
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
