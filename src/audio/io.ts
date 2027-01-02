import { separatorNames, type Separator } from './separate.ts'
import { separateFission } from './fission.ts'
import type { PodMeter } from './runpod.ts'
import { deviceLanes } from './capacity.ts'
import { desktopJob, desktopModels, desktopSeparation } from './desktop.ts'
import { dictionSequence } from './articulation.ts'
import { lyricBlock } from './lyricBlock.ts'
import { koreanCues } from './hangul.ts'
import type { Signature, Match } from './match.ts'
import { serviceJob, taskPorts, taskWorker, type TaskWorker } from './taskWorker.ts'
import { ExportWriter, withExport } from './androidExport.ts'
import { androidSeparation } from './androidSeparation.ts'
import { Channel, isTauri, invoke } from '@tauri-apps/api/core'
import { SR, type Frame, type GuidePitch, type GuideMethod, type Cue, type LyricLanguage } from './core.ts'

export type AudioSource = File | { videoId: string }

export type Download = { stage: string; percent: number }

export async function readYoutube(
  id: string,
  signal: AbortSignal,
  update: (state: Download) => void,
  videoOnly = false,
): Promise<{ data: ArrayBuffer; title: string }> {
  if (isTauri()) {
    signal.throwIfAborted()
    const progress = new Channel<Download>()
    const title = new Channel<string>()
    const metadata = new Promise<string>((resolve) => (title.onmessage = resolve))
    return new Promise((resolve, reject) => {
      const cancel = () => {
        void invoke('cancel_youtube', { token: progress.id }).catch(console.warn)
        reject(signal.reason)
      }
      // An immediate abort can reach the native side before the job is registered.
      // The first progress message confirms that its token is now active.
      progress.onmessage = (state) => {
        if (signal.aborted) {
          progress.onmessage = () => {}
          return cancel()
        }
        progress.onmessage = update
        update(state)
      }
      signal.addEventListener('abort', cancel, { once: true })
      Promise.all([invoke<ArrayBuffer>('youtube_audio', { id, progress, title, videoOnly }), metadata])
        .then(([data, title]) => resolve({ data, title }), reject)
        .finally(() => {
          // Late native progress must not put the UI back in the download stage.
          progress.onmessage = () => {}
          signal.removeEventListener('abort', cancel)
        })
    })
  }
  const headers = new Headers({ 'x-video-id': id })
  if (videoOnly) headers.set('x-video-only', '1')
  const response = await fetch('/api/youtube', { method: 'POST', headers, signal })
  if (!response.ok) throw Error((await response.text()).slice(0, 150) || 'YouTube 연결을 확인하세요.')
  if (response.headers.get('content-type')?.includes('text/html'))
    throw Error('앱 또는 로컬 서버에서 연결하세요.')
  let title = ''
  try {
    title = decodeURIComponent(response.headers.get('x-video-title') ?? '')
  } catch {
    // Use the video ID when an older or custom server has no usable title.
  }
  return { data: await response.arrayBuffer(), title }
}
export function videoFile(file: File) {
  return file.type.startsWith('video/') || /\.(mp4|m4v|mov|mkv|webm|avi|ogv|3gp)$/i.test(file.name)
}
export async function decode(data: ArrayBuffer | File, signal?: AbortSignal, includeVideo = false) {
  let buffer: AudioBuffer | undefined
  let video: { file: File; start: number } | undefined
  if (data instanceof File && videoFile(data)) {
    try {
      const decoded = await (await import('./video.ts')).readVideo(data, signal, includeVideo)
      buffer = decoded.buffer
      video = decoded.video
    } catch (e) {
      signal?.throwIfAborted()
      console.info('기본 미디어 디코더로 재시도합니다.', e)
      if (includeVideo) video = { file: data, start: 0 }
    }
  }
  if (!buffer) {
    const ctx = new OfflineAudioContext(2, 1, SR)
    try {
      buffer = await ctx.decodeAudioData(data instanceof File ? await data.arrayBuffer() : data)
    } catch {
      throw Error('이 기기에서 오디오를 해석할 수 없습니다. 다른 형식이나 WAV 파일을 사용하세요.')
    }
  }
  signal?.throwIfAborted()
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : undefined
  return { left, right, video }
}
export async function mono(data: ArrayBuffer | File, signal: AbortSignal) {
  return downmix(await decode(data, signal))
}
export function downmix({ left, right }: { left: Float32Array; right?: Float32Array }) {
  if (right) for (let i = 0; i < left.length; i++) left[i] = 0.5 * (left[i] + right[i])
  return left
}
export type Status = {
  stage: string
  progress: number
  pod?: PodMeter
  serviceReported?: boolean
  downloads?: (Download & { name: string })[]
}
type Stems = {
  backingVocals?: Float32Array
  guide: Float32Array
  duet?: Float32Array
  wetGuide?: Float32Array
  bgv?: Float32Array
  backing: Float32Array
  pitch?: GuidePitch
}
type Retry = { retry: true; left: Float32Array; right?: Float32Array }

export async function analyze(
  left: Float32Array,
  right: Float32Array | undefined,
  mode:
    | GuideMethod
    | { mode: Exclude<GuideMethod, 'solo'>; separated: true; refined?: boolean }
    | 'student'
    | {
        tempo: number
        key: number
        backingKey: number
        backingTempo?: number
        bed?: Float32Array
        wetGuide?: Float32Array
        bgv?: Float32Array
        pitch?: GuidePitch
      },
  gate: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
  warn: (msg: string) => void,
  quick = false,
  serial = false,
  separator: Separator = 'neri',
  includeBacking = true,
) {
  // ONNX Runtime selects its thread pool once per worker. Restrict parallelism
  // to the original-song models, separation and FCPE. RMVPE and the small classifiers
  // need their original reduction order, including at decision thresholds.
  let stems: Stems | undefined
  const threads = serial ? 1 : deviceLanes(left.byteLength + (right?.byteLength ?? 0))
  // Releasing an ORT session does not shrink the worker's WASM memory.
  // On Android, end the separation worker before loading the pitch model,
  // including when the service has requested single-threaded inference.
  const isolateSeparation = /Android/i.test(globalThis.navigator?.userAgent ?? '')
  if (
    (mode === 'split' || mode === 'rmvpe' || mode === 'fcpe' || mode === 'swift' || mode === 'mftfa') &&
    !taskPorts.has(signal)
  ) {
    const originalPitch =
      (mode === 'split' || mode === 'mftfa') && (separator === 'neri' || separator.model !== 'v1-Large')
    let pitch: GuidePitch | undefined
    if (separator === 'neri' || originalPitch) {
      // A failed parallel melody pass returns the original PCM. Only start
      // the whole-song engine once the pitch pass has succeeded.
      type Melody = { left: Float32Array; right?: Float32Array; pitch: GuidePitch }
      const firstPass = (threads: number) => {
        const native =
          separator === 'neri'
            ? (androidSeparation(serial, () => progress({ stage: '분리 작업 복구 중', progress: 0 })) ??
              (isTauri() && !isolateSeparation ? desktopSeparation() : undefined))
            : undefined
        if (!native && separator === 'neri') throw Error('보컬 분리는 설치된 앱에서 사용할 수 있습니다.')
        return runWorker<Stems | Melody | Retry>(
          taskWorker('analyze', signal),
          signal,
          progress,
          (worker) =>
            worker.postMessage(
              { left, right, mode, threads, isolateSeparation, pitchOnly: !native },
              right ? [left.buffer, right.buffer] : [left.buffer],
            ),
          warn,
          native,
        ).finally(() => native?.close())
      }
      let result = await firstPass(threads)
      signal.throwIfAborted()
      if ('retry' in result) {
        left = result.left
        right = result.right
        result = await firstPass(1)
        signal.throwIfAborted()
      }
      if ('retry' in result) throw Error('분석 작업을 시작할 수 없습니다.')
      if ('guide' in result) stems = result
      else {
        left = result.left
        right = result.right
        pitch = result.pitch
      }
    }
    if (separator !== 'neri') {
      const stage = separatorNames[separator.model]
      const update = (n: number) => progress({ stage, progress: originalPitch ? 0.4 + n * 0.5 : n * 0.6 })
      update(0)
      const tracks = await separateFission(left, right, separator, includeBacking, signal, update)
      stems = { ...tracks, pitch }
      update(1)
    }
    if (!stems) throw Error('분석 작업을 시작할 수 없습니다.')
    left = stems.guide
    right = undefined
  }
  const transfer = [left.buffer]
  if (right) transfer.push(right.buffer)
  if (typeof mode === 'object' && 'wetGuide' in mode && mode.wetGuide) transfer.push(mode.wetGuide.buffer)
  if (typeof mode === 'object' && 'bgv' in mode && mode.bgv) transfer.push(mode.bgv.buffer)
  if (stems?.pitch) transfer.push(stems.pitch.hz.buffer, stems.pitch.confidence.buffer)
  const options = typeof mode === 'string' ? { mode, separated: !!stems, pitch: stems?.pitch } : mode
  const result = await runWorker<{
    guide: Float32Array
    duet?: Float32Array
    wetGuide?: Float32Array
    bgv?: Float32Array
    backing?: Float32Array
    backingVocals?: Float32Array
    engine?: string
    frames: Frame[]
    pitch?: GuidePitch
  }>(
    taskWorker('analyze', signal),
    signal,
    progress,
    (worker) => worker.postMessage({ left, right, gate, quick, ...options }, transfer),
    warn,
  )
  if (stems) {
    result.backing = stems.backing
    result.duet = stems.duet
    result.wetGuide = stems.wetGuide
    result.bgv = stems.bgv
    result.backingVocals = stems.backingVocals
  }
  return result
}

export function alignOriginal(
  mix: Float32Array,
  supplied: Float32Array,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  return runWorker<{
    guide: Float32Array
    reference: Signature
    supplied: Float32Array
    timing: { offset: number; rate: number }
  }>(taskWorker('match', signal), signal, progress, (worker) => {
    worker.postMessage({ mix, supplied }, [mix.buffer, supplied.buffer])
  })
}
// Capture the separated track before it is replaced. A missing optional
// reference must never prevent importing an otherwise usable song.
export async function captureReference(
  capture: Float32Array,
  signal: AbortSignal,
  progress: (s: Status) => void,
  ownership: 'retain' | 'transfer' = 'retain',
) {
  try {
    const data = await runWorker<{ reference: Signature }>(
      taskWorker('match', signal),
      signal,
      progress,
      (worker) => worker.postMessage({ capture }, ownership === 'transfer' ? [capture.buffer] : []),
    )
    return data.reference
  } catch (error) {
    signal.throwIfAborted()
    console.warn(error)
  }
}

export async function matchBacking(
  guide: Float32Array,
  backing: Float32Array,
  reference: Signature | undefined,
  limit: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  // Process one buffer at a time. Transferring the studio's own buffers
  // would detach them and break playback on cancellation.
  const data = await runWorker<{ result: Match }>(
    taskWorker('match', signal),
    signal,
    progress,
    (worker, next) =>
      worker.postMessage(
        next === 1
          ? { backing, limit, fallback: !!reference }
          : !next && reference
            ? { reference }
            : { guide, limit },
      ),
  )
  return data.result
}

export function adjustBacking(
  samples: Float32Array,
  tempo: number,
  key: number,
  signal: AbortSignal,
  progress: (state: Status) => void,
) {
  return runWorker<{ backing: Float32Array }>(taskWorker('analyze', signal), signal, progress, (worker) =>
    worker.postMessage({ backingOnly: samples, tempo, key }),
  )
}
// Exercise each stage of Japanese lyric recognition in its normal worker.
// A test tone need not produce words. Only the stage's completed response
// is checked, and no cue or PCM is retained.
export async function probeJapaneseStage(stage: 'zipa' | 'romaji', signal: AbortSignal) {
  const samples = new Float32Array(Math.round(2.5 * SR))
  for (let i = SR; i < SR * 1.5; i++) samples[i] = 0.18 * Math.sin((440 * Math.PI * i) / SR)
  const result = await runWorker<{ blocks?: Cue[][]; cues?: Cue[] }>(
    taskWorker('lyrics', signal),
    signal,
    () => {},
    (worker) =>
      worker.postMessage(
        {
          samples,
          start: 0,
          end: 0.5,
          duration: 0.5,
          language: 'ja',
          anchors: stage === 'romaji' ? [] : undefined,
        },
        [samples.buffer],
      ),
  )
  return stage === 'romaji' ? Array.isArray(result.cues) : Array.isArray(result.blocks?.[0])
}
export async function recognizeLyrics(
  guide: Float32Array,
  language: LyricLanguage,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  if (taskPorts.has(signal)) {
    const samples = guide.slice()
    return serviceJob<{ language: LyricLanguage; cues: Cue[] }>(
      signal,
      'lyrics',
      { samples, language },
      progress,
      [samples.buffer],
    )!
  }
  const duration = guide.length / SR
  if (language === 'ko') {
    const models = await desktopModels(signal)
    for (const model of ['qwen17', 'qwen'] as const) {
      if (!models.has(model)) continue
      try {
        progress({ stage: 'Qwen3-ASR · Qwen3-ForcedAligner', progress: 0 })
        const words = await desktopJob<Cue[]>(model, guide, signal)
        const cues = koreanCues(
          words.filter((v, i) => v.t >= 0 && v.t < duration && (!i || v.t > words[i - 1].t)),
          duration,
        )
        if (cues.length) return { language, cues }
      } catch (error) {
        signal.throwIfAborted()
        console.warn(error)
      }
    }
  }
  // Terminate the ZIPA worker (and its WASM heap) before loading HuBERT.
  // Only compact per-block phone events cross the boundary between passes.
  function pass<T>(anchors?: Cue[][]) {
    return runWorker<T>(taskWorker('lyrics', signal), signal, progress, (worker, start) => {
      const ratio = start / duration
      progress(
        language !== 'ja'
          ? { stage: '가이드 한글 발음 분석', progress: ratio }
          : anchors
            ? { stage: 'RomajiASR · 한글 발음과 시작 시각 맞추기', progress: 0.4 + 0.6 * ratio }
            : { stage: 'ZIPA · 일본어 소리의 시작 시각 찾기', progress: 0.4 * ratio },
      )
      const block = lyricBlock(guide, language, start, anchors)
      worker.postMessage(block, [block.samples.buffer])
    })
  }
  const first = language === 'ja' ? await pass<{ blocks: Cue[][] }>() : undefined
  signal.throwIfAborted()
  const { cues } = await pass<{ cues: Cue[] }>(first?.blocks)
  if (!cues.length) throw Error('가이드에서 발음을 찾지 못했습니다. 발음 설정에서 직접 입력할 수 있어요.')
  return { language, cues }
}
export async function alignDiction(
  track: Pick<import('./core.ts').Track, 'start' | 'samples'>,
  cues: Cue[],
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  if (taskPorts.has(signal)) {
    const samples = track.samples.slice()
    return serviceJob<(import('./articulation.ts').Diction | null)[]>(
      signal,
      'diction',
      { samples, start: track.start, cues },
      progress,
      [samples.buffer],
    )!
  }
  const duration = track.samples.length / SR
  if ((await desktopModels(signal)).has('kara')) {
    const lines = cues.filter((c) => c.t >= track.start && c.t < track.start + duration)
    if (lines.length && lines.every((c) => !c.mora && !c.kana && /^[가-힣]$/.test(c.text))) {
      progress({ stage: 'Echora Kara', progress: 0 })
      const starts = await desktopJob<(number | null)[]>(
        'kara',
        track.samples,
        signal,
        lines.map((c) => c.text),
      ).catch((error) => {
        signal.throwIfAborted()
        console.warn(error)
        return []
      })
      if (
        starts.length === lines.length &&
        starts.every((t, i) => t != null && t >= 0 && t < duration * 1000 && (!i || t > starts[i - 1]!))
      ) {
        const times = new Map(lines.map((c, i) => [c, track.start + starts[i]! / 1000]))
        cues = cues.map((c) => ({ ...c, t: times.get(c) ?? c.t }))
      }
    }
  }
  const plan = dictionSequence(
    cues,
    Math.max(track.start + duration, (cues.at(-1)?.marks?.at(-1) ?? 0) + 0.1),
  )
  const { aligned } = await runWorker<{ aligned: (import('./articulation.ts').Diction | null)[] }>(
    taskWorker('lyrics', signal),
    signal,
    progress,
    (worker, start) => {
      const end = Math.min(start + 12, duration)
      const left = (start - 1) * SR,
        right = Math.round((end + 1) * SR)
      const samples = new Float32Array(right - left)
      samples.set(track.samples.subarray(Math.max(0, left), right), Math.max(0, -left))
      progress({ stage: 'ZIPA · 첫 자음·모음·끝 자음 정렬', progress: start / duration })
      worker.postMessage({ samples, start, end, duration, align: { cues: plan.rows, offset: track.start } }, [
        samples.buffer,
      ])
    },
  )
  return plan.collect(aligned)
}
export async function analyzeStructure(
  song: import('./core.ts').Song,
  offset: number,
  bpm: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  // Use the browser's bandlimited sample-rate converter and keep the source tracks intact.
  const ctx = new OfflineAudioContext(1, Math.ceil(song.duration * 22050), 22050)
  function add(samples: Float32Array | undefined, start: number) {
    if (!samples?.length || -start * SR >= samples.length) return
    const buf = ctx.createBuffer(1, samples.length, SR)
    buf.getChannelData(0).set(samples)
    const node = ctx.createBufferSource()
    node.buffer = buf
    node.connect(ctx.destination)
    node.start(Math.max(0, start), Math.max(0, -start))
  }
  add(song.guide?.samples, song.guide?.start ?? 0)
  add(song.backing, offset)
  const x = (await ctx.startRendering()).getChannelData(0).slice()
  signal.throwIfAborted()
  let ticks: { beats: number[]; bars: number[] } | undefined
  if (!bpm && (await desktopModels(signal)).has('md')) {
    progress({ stage: 'MD Beat This!', progress: 0 })
    try {
      const estimate = await desktopJob<{ beats: number[]; bars: number[] }>('md', x, signal)
      if (
        estimate.beats.length >= 8 &&
        estimate.beats.every((t, i) => Number.isFinite(t) && t >= 0 && (!i || t > estimate.beats[i - 1]))
      )
        ticks = estimate
    } catch (error) {
      signal.throwIfAborted()
      console.warn(error)
    }
  }
  const { result } = await runWorker<{ result: import('./structure.ts').Sections }>(
    taskWorker('structure', signal),
    signal,
    progress,
    (worker) => worker.postMessage({ x, bpm, ticks }, [x.buffer]),
  )
  return result
}

function runWorker<T>(
  worker: TaskWorker,
  signal: AbortSignal,
  progress: (s: Status) => void,
  send: (worker: TaskWorker, start: number) => void,
  warn?: (msg: string) => void,
  native?: ReturnType<typeof androidSeparation> | ReturnType<typeof desktopSeparation>,
) {
  return new Promise<T>((ok, fail) => {
    const cancel = () => {
      worker.terminate()
      fail(new DOMException('취소', 'AbortError'))
    }
    if (signal.aborted) {
      cancel()
      return
    }
    signal.addEventListener('abort', cancel, { once: true })
    function close() {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    worker.onmessage = ({ data }) => {
      if (signal.aborted) return
      if (data.native) {
        if (!native) {
          close()
          fail(Error('보컬 분리는 설치된 앱에서 사용할 수 있습니다.'))
          return
        }
        const port: MessagePort = data.native
        void native
          .run(data.input)
          .then(
            (output) => port.postMessage(output, [output.buffer]),
            () => port.postMessage(null),
          )
          .finally(() => port.close())
        return
      }
      if (data.stage) progress(data)
      if (data.warning) warn?.(data.warning)
      if (data.next != null) send(worker, data.next)
      if (data.error) {
        close()
        fail(Error(data.error))
      }
      if (data.done) {
        close()
        ok(data)
      }
    }
    worker.onerror = worker.onmessageerror = () => {
      close()
      fail(Error('분석 작업을 시작할 수 없습니다.'))
    }
    send(worker, 0)
  })
}
// Windows reserves device names even before an extension (e.g. AUX.take.wav).
// Apply the same rules to suggested save names and entries inside a ZIP.
export function exportFilename(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[ .]+$/, '') || '녹음'
  return /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(clean) ? '_' + clean : clean
}
export async function saveFile(name: string, data: Uint8Array | Blob, mime: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  name = exportFilename(name)
  if (isTauri()) {
    if (/Android/i.test(navigator.userAgent)) {
      return withExport(crypto.randomUUID(), async (send) => {
        const writer = new ExportWriter(send, signal ?? new AbortController().signal)
        if (data instanceof Blob) await writer.writeBlob(data)
        else await writer.write(data)
        await writer.seal(name)
        await send({ operation: 'prepare' })
        await send({ operation: 'save', name, mime })
      })
    }
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const path = await save({
      defaultPath: name,
      filters: [{ name: mime, extensions: [name.split('.').at(-1)!] }],
    })
    // Stream-based plugin writes require open/write permissions. Keep the
    // existing write-file capability and read only after the user picks a path.
    if (!path) {
      if (signal) throw new DOMException('취소', 'AbortError')
      return
    }
    signal?.throwIfAborted()
    const chunk = 4 * 1024 * 1024
    if (data instanceof Blob && data.size > chunk) {
      // Once a destination is selected, finish the write even if the panel closes.
      for (let start = 0; start < data.size; start += chunk) {
        const part = data.slice(start, start + chunk)
        await writeFile(path, new Uint8Array(await part.arrayBuffer()), { append: start > 0 })
      }
    } else await writeFile(path, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data)
    return
  }
  const link = document.createElement('a')
  const file = data instanceof Blob ? data : new Blob([data as Uint8Array<ArrayBuffer>], { type: mime })
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export async function separateChoir(
  pack: Blob,
  samples: Float32Array,
  start: number,
  signal: AbortSignal,
  progress: (s: Status) => void,
) {
  return (
    await runWorker<{ tracks: import('./core.ts').Track[] }>(
      taskWorker('choir', signal),
      signal,
      progress,
      (worker) => worker.postMessage({ pack, samples, start }, [samples.buffer]),
    )
  ).tracks
}
