// This page is created by ProcessingService, never attached to an Activity.
// No Tauri bridge, microphone, DOM rendering or background timers are needed.
import { term } from '../i18n/index.ts'
import { alignDiction, recognizeLyrics, type Status } from './io.ts'
import type { Cue, LyricLanguage } from './core.ts'
import { importSong, type SongRequest } from './importSong.ts'
import { ExportWriter, ExportError } from './androidExport.ts'
import type { TakeRequest } from '../charts/download.ts'
import { workers, type TaskKind } from './taskWorker.ts'

// Transfer the large PCM, pitch and encoded packet buffers in both directions.
// Frame annotations are plain objects, with no buffers to detach.
function buffers(data: any) {
  const result = new Set<ArrayBuffer>()
  const add = (value: unknown) => {
    if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) result.add(value.buffer)
  }
  for (const value of Object.values(data)) add(value)
  add(data.pitch?.hz)
  add(data.pitch?.confidence)
  add(data.guide?.samples)
  add(data.guide?.pitch?.hz)
  add(data.guide?.pitch?.confidence)
  if (data.tracks) for (const track of data.tracks) add(track.samples)
  return [...result]
}

type Job =
  | { kind: 'import'; request: SongRequest }
  | { kind: 'export'; request: TakeRequest }
  | { kind: 'lyrics'; request: { samples: Float32Array; language: LyricLanguage } }
  | { kind: 'diction'; request: { samples: Float32Array; start: number; cues: Cue[] } }

function reporter(send: (data: object) => void, channel: MessagePort) {
  let lastStage = '',
    lastPercent = -1,
    lastTime = 0
  return function progress(status: Status) {
    const { stage, progress } = status
    const percent = progress > 0 ? Math.floor(progress * 100) : -1
    const now = performance.now()
    if (stage === lastStage && (percent === lastPercent || (percent < 100 && now - lastTime < 700))) return
    lastStage = stage
    lastPercent = percent
    lastTime = now
    // The Activity may stop receiving messages five minutes after Home.
    // Send real progress to Android independently of that message queue.
    send({ stage: term(stage), percent, cancellable: stage !== '곡 보관함에 저장 중' })
    channel.postMessage({ ...status, serviceReported: true })
  }
}

async function run(job: Job, channel: MessagePort, control: MessagePort, serial: boolean) {
  const { signal } = new AbortController()
  const send = (value: object) => control.postMessage(JSON.stringify(value))
  const progress = reporter(send, channel)
  try {
    if (job.kind === 'import') {
      const value = await importSong(job.request, signal, progress, true, serial)
      channel.postMessage({ value }, buffers(value.song))
      send({ result: value.library?.state === 'saved' ? 'done' : 'error' })
    } else if (job.kind === 'lyrics' || job.kind === 'diction') {
      const value =
        job.kind === 'lyrics'
          ? await recognizeLyrics(job.request.samples, job.request.language, signal, progress)
          : await alignDiction(job.request, job.request.cues, signal, progress)
      channel.postMessage({ value })
      send({ result: 'done' })
    } else {
      const { renderTake } = await import('../charts/download.ts')
      const writer = new ExportWriter(
        (args) =>
          new Promise<void>((resolve, reject) => {
            control.onmessage = ({ data }) => (data === 'ok' ? resolve() : reject(new ExportError()))
            send(args)
          }),
        signal,
      )
      const value = await renderTake(job.request, signal, progress, writer)
      channel.postMessage({ value })
      send({ result: 'save' })
    }
  } catch (e) {
    channel.postMessage({ error: e instanceof Error ? e.message : String(e) })
    send({ result: 'error' })
  } finally {
    channel.close()
  }
}

window.onmessage = (event) => {
  const [host, control] = event.ports
  const serial = event.data === 'stvorhy-work-serial'
  if (event.source || !host || !control || (!serial && event.data !== 'stvorhy-work')) return
  window.onmessage = null
  host.onmessage = ({ data: kind, ports }: MessageEvent<TaskKind | Job>) => {
    const channel = ports[0]
    if (!channel) return
    if (typeof kind !== 'string') return void run(kind, channel, control, serial)
    if (!Object.hasOwn(workers, kind)) return
    const fail = () => channel.postMessage({ error: '분석 작업을 시작할 수 없습니다.' })
    try {
      const worker = workers[kind]()
      channel.onmessage = ({ data }) => {
        if (data === null) {
          worker.terminate()
          channel.close()
        } else worker.postMessage(data, buffers(data))
      }
      const send = (value: object) => control.postMessage(JSON.stringify(value))
      const progress = reporter(send, channel)
      worker.onmessage = ({ data }) => {
        if (data.stage) return progress(data)
        channel.postMessage(data, buffers(data))
        if (data.done || data.error) {
          worker.terminate()
          channel.close()
          send({ result: data.error ? 'error' : 'done' })
        }
      }
      worker.onerror = worker.onmessageerror = channel.onmessageerror = fail
    } catch {
      fail()
    }
  }
  host.postMessage('ready')
}
