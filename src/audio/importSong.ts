import { separateFission } from './fission.ts'
import { detector } from './provenance.ts'
import { SR, leadSamples, pitchModelNames, type GuideMethod, type LyricLanguage, type Song } from './core.ts'
import {
  analyze,
  alignOriginal,
  captureReference,
  decode,
  downmix,
  mono,
  recognizeLyrics,
  type Status,
} from './io.ts'
import type { PodMeter } from './runpod.ts'
import { efforts, separatorNames, vocalModelNames, type Separator } from './separate.ts'
import { saveSong, saveSongBackground, videoStorageWarning, type SongBackground } from '../library.ts'

export const pendingSong = 'stvorhy-pending-song'
export type SongRequest = {
  includeVideo?: boolean
  picture?: Blob
  originalBacking?: boolean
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
  {
    data,
    title,
    bed,
    mode,
    language,
    gate,
    profile,
    originalBacking,
    includeVideo,
    picture,
    separator = 'neri',
  }: SongRequest,
  signal: AbortSignal,
  progress: (status: Status) => void,
  commit = false,
  serial = false,
) {
  if (originalBacking && (mode !== 'swift' || !bed)) throw Error('원곡과 동일한 반주 파일을 선택하세요.')
  let audio: { left: Float32Array; right?: Float32Array; video?: SongBackground } = await decode(
    data,
    signal,
    includeVideo,
  )
  const video = picture ? { file: picture, start: 0 } : audio.video
  let warning = ''
  let firstWarning = ''
  let reference: Song['reference']
  let prepared: Float32Array | undefined
  let offset = 0
  // The original backing is the separator in this mode. Finish cancellation
  // before starting any analysis worker. An alignment error ends the import.
  if (originalBacking && bed) {
    const mix = downmix(audio)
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
  }
  let result: Awaited<ReturnType<typeof analyze>>
  let duet: Song['duet']
  let lyrics: Song['lyrics']
  const threshold = mode === 'solo' || mode === 'swift' ? -55 : gate
  const remote = separator !== 'neri' && separator.runpod && mode !== 'solo' && !originalBacking
  if (remote) {
    const headings = {
      weights: 'Runpod',
      separate: separatorNames[separator.model],
      ...vocalModelNames,
      pitch: pitchModelNames[mode],
      pitchB: pitchModelNames[mode],
    }
    const update = (fraction: number, pod: PodMeter) => {
      const stage = pod.step === 'analyze' ? headings[pod.phase] : 'Runpod'
      progress({ stage, progress: fraction, pod })
    }
    update(0, { step: 'prepare', label: '음원 준비' })
    const tracks = await separateFission(audio.left, audio.right, separator, !bed, signal, update, {
      mode,
      gate: threshold,
    })
    const analysis = tracks.result
    if (!analysis) throw Error('Runpod · 분석 결과')
    result = {
      guide: tracks.guide,
      wetGuide: tracks.wetGuide,
      bgv: tracks.bgv,
      backing: tracks.backing,
      frames: analysis.frames,
      pitch: analysis.pitch,
      engine: mode,
    }
    if (tracks.duet && tracks.duetResult) {
      const { frames, pitch, warning } = tracks.duetResult
      duet = { samples: tracks.duet, frames, pitch, start: 0, fallback: warning }
    }
    firstWarning = analysis.warning ?? ''
    warning = firstWarning || tracks.duetResult?.warning || ''
  } else {
    result = await analyze(
      audio.left,
      audio.right,
      originalBacking ? { mode: 'swift', separated: true, refined: true } : mode,
      threshold,
      signal,
      progress,
      (text) => {
        firstWarning = warning = text
      },
      false,
      serial,
      separator,
      !bed,
    )
    if (result.duet && mode !== 'solo') {
      let fallback: string | undefined
      const second = await analyze(
        result.duet,
        undefined,
        { mode, separated: true },
        threshold,
        signal,
        (status) => progress({ ...status, stage: status.stage + ' · B' }),
        (text) => {
          fallback = text
        },
        false,
        serial,
      )
      duet = { samples: second.guide, frames: second.frames, pitch: second.pitch, start: 0, fallback }
      warning ||= fallback ?? ''
    }
  }
  if (duet?.pitch) duet.pitch.afterSeparation = true
  if (
    !originalBacking &&
    mode !== 'solo' &&
    separator !== 'neri' &&
    separator.model === 'v1-Large' &&
    result.pitch
  )
    result.pitch.afterSeparation = true
  const track = { samples: result.guide, frames: result.frames, pitch: result.pitch, start: 0 }
  // Only the alignment signature survives replacement. Give the scratch
  // track to the matching worker, unlike a backing still used by Studio.
  if (bed && result.backing) reference = await captureReference(result.backing, signal, progress, 'transfer')
  // Pronunciation always runs on this device, using the final guide.
  if (language) {
    try {
      const vocals = leadSamples(track.samples, duet?.samples)
      lyrics = await recognizeLyrics(vocals, language, signal, progress)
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
        originalBacking || mode === 'solo'
          ? detector(result.engine)
          : detector(result.engine) +
            ' · ' +
            (separator === 'neri'
              ? separatorNames.neri
              : separatorNames[separator.model] +
                ' · ' +
                efforts[separator.effort] +
                (separator.bgv ? ' · ' + vocalModelNames.bgv : '') +
                (separator.dereverb ? ' · ' + vocalModelNames.dereverb : '') +
                (duet ? ' · ' + vocalModelNames.duet : '')),
      selected: mode,
      fallback: firstWarning || undefined,
    },
    wetGuide: result.wetGuide,
    bgv: result.bgv,
    backingVocals: bed ? undefined : result.backingVocals,
    lyrics,
    backing,
    reference,
    separated: mode !== 'solo' && !bed,
    bedName:
      bed?.data instanceof File ? bed.data.name : (bed?.title ?? (backing ? '분리한 반주' : undefined)),
  }
  if (duet) song.duet = { ...duet, engine: song.guide?.engine, selected: mode }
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
          hasReverb: !!song.wetGuide,
          hasDuet: !!duet,
          hasBgv: !!song.bgv,
          hasBacking: !!backing,
          mix: {
            guide: backing && !duet ? 0 : 0.65,
            duet: duet ? 0.65 : undefined,
            backing: 0.85,
            bgv: song.bgv ? 0.85 : undefined,
          },
          offset,
          tempo: 1,
          key: 0,
          backingKey: 0,
        },
        song,
      )
      library = { id, state: 'saved' }
      if (video && !(await saveSongBackground(id, video))) warning ||= videoStorageWarning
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
  return { song, library, warning, offset, video }
}
export type ImportedSong = Awaited<ReturnType<typeof importSong>>
