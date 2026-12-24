import { isTauri } from '@tauri-apps/api/core'
import { SR, type Track, type Segment, type Song } from '../../audio/core.ts'
import { analyzePcm } from './detection.ts'
import { modelVersions } from '../../audio/installed.generated.ts'

type Coverage = { version: string; files: string[]; models: string[]; entryFiles?: string[] }
export function coverage(): Promise<Coverage | undefined> {
  if (isTauri())
    return Promise.resolve({
      version: 'Tauri',
      files: [],
      models: [...Object.keys(modelVersions), 'romaji', 'zipa'].map((x) => '/models/' + x + '.onnx'),
    })
  const worker = navigator.serviceWorker?.controller
  if (!worker) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const finish = (data?: Coverage) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(data)
    }
    const timer = setTimeout(() => finish(), 4000)
    channel.port1.onmessage = ({ data }) => finish(data ?? undefined)
    try {
      worker.postMessage('stvorhy-lesson-check', [channel.port2])
    } catch {
      finish()
    }
  })
}

export function canOpen(status: Coverage | undefined, stage: 'app' | 'paper' | 'model', name = '') {
  if (!status) return false
  if (stage === 'app')
    return !status.files.some(
      (f) =>
        ['/index.html', '/input.js'].includes(f) ||
        status.entryFiles?.includes(f) ||
        /^\/assets\/(?:index|startup|i18n|recording|importSong|rolldown-runtime|dialogs|panels|messages|Preflight|Offline|preflight|live)[.-]/.test(
          f,
        ),
    )
  if (stage === 'paper') return !status.files.some((f) => f.startsWith('/assets/pdf'))
  const speech = name === 'zipa' || name === 'romaji'
  if (
    speech &&
    (status.files.includes('/models/' + name + '.txt') ||
      status.files.some((x) => x.startsWith('/assets/lyrics.worker-')))
  )
    return false
  return (
    status.models.includes('/models/' + name + '.onnx') &&
    !status.files.includes('/models/' + name + '.onnx') &&
    !status.files.some(
      (f) =>
        f.includes('ort-wasm-simd-threaded.') ||
        /^\/assets\/(?:runtime|models|ort\.wasm)[.-]/.test(f) ||
        (!speech && f.startsWith('/assets/checkModel-')),
    )
  )
}

export async function renderProbe(track: Track, range: Segment) {
  if (!(track?.samples instanceof Float32Array)) return false
  const a = Math.max(0, Math.round((range[0] - track.start) * SR))
  const b = Math.min(track.samples.length, Math.round((range[1] - track.start) * SR))
  if (!(b > a)) return false
  const len = Math.min(b - a, SR)
  const test = track.samples.subarray(a, a + len)
  if (!test.every(Number.isFinite)) return false
  const ctx = new OfflineAudioContext(1, len, SR)
  const buf = ctx.createBuffer(1, len, SR)
  buf.getChannelData(0).set(test)
  const node = ctx.createBufferSource()
  node.buffer = buf
  node.connect(ctx.destination)
  node.start()
  const data = (await ctx.startRendering()).getChannelData(0)
  return data.length === len && data.every((v, i) => Math.abs(v - test[i]) < 1e-5)
}

export async function songProbe(song: Song, range: Segment, offset: number) {
  if (!song || !Number.isFinite(song.duration) || range[0] >= song.duration || (!song.guide && !song.backing))
    return false
  if (song.guide && !(await renderProbe(song.guide, range))) return false
  if (song.backing && !(await renderProbe({ start: offset, samples: song.backing, frames: [] }, range)))
    return false
  return true
}
export async function clipProbe(blob: Blob, type: 'audio' | 'video') {
  if (!(blob instanceof Blob) || !blob.type.startsWith(type + '/') || !blob.size) return false
  const url = URL.createObjectURL(blob)
  const node = document.createElement(type)
  node.muted = true
  node.preload = 'auto'
  if (node instanceof HTMLVideoElement) node.playsInline = true
  try {
    return await new Promise<boolean>((resolve) => {
      const ready = (yes: boolean) => {
        clearTimeout(timer)
        resolve(yes)
      }
      const timer = setTimeout(() => ready(false), 8500)
      node.onloadeddata = () => ready(true)
      node.onerror = () => ready(false)
      node.src = url
      node.load()
    })
  } finally {
    node.onloadeddata = node.onerror = null
    node.removeAttribute('src')
    node.load()
    URL.revokeObjectURL(url)
  }
}
export async function paperProbe(blob: Blob, page: number) {
  if (!(blob instanceof Blob) || !blob.size) return false
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  lib.GlobalWorkerOptions.workerSrc = worker.default
  const task = lib.getDocument({
    data: await blob.arrayBuffer(),
    enableXfa: false,
    useSystemFonts: true,
    stopAtErrors: true,
    maxImageSize: 16e6,
  })
  task.onPassword = () => void task.destroy()
  try {
    const doc = await task.promise
    if (page < 1 || page > doc.numPages) return false
    const sheet = await doc.getPage(page)
    const canvas = document.createElement('canvas')
    const base = sheet.getViewport({ scale: 1 })
    const viewport = sheet.getViewport({ scale: Math.min(390 / base.width, 500 / base.height) })
    canvas.width = viewport.width
    canvas.height = viewport.height
    await sheet.render({ canvas, viewport }).promise
    return canvas.width > 0 && canvas.height > 0
  } finally {
    await task.destroy()
  }
}
export function dspProbe() {
  const tone = Float32Array.from({ length: SR / 2 }, (_, i) => 0.2 * Math.sin((440 * Math.PI * i) / SR))
  return analyzePcm(tone).filter((x) => Math.abs(x.hz - 220) < 2).length >= 12
}
export function linkHosts(fields: (string | undefined)[]) {
  const hosts = new Set<string>()
  for (const field of fields)
    for (const match of field?.matchAll(/https?:\/\/[^\s<>"']+/gi) ?? []) {
      try {
        hosts.add(new URL(match[0]).host)
      } catch {}
    }
  return Array.from(hosts)
}
