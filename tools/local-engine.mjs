import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scripts = {
  list: 'py',
  fission: 'fission',
  sub: 'py',
  md: 'py',
  qwen: 'qpy',
  qwen17: 'qpy',
  kara: 'kara',
  stars: 'starsenv',
  tract: 'tract',
}

// Keep the local speech encoder warm, with at most one window in flight.
// The child exits after 15 seconds without input. Never queue microphone PCM.
let encoder
function tract(req, res, root, finish) {
  if (Number(req.headers['content-length']) !== 17640 * 4) return finish(413)
  if (encoder?.busy) return finish(429)
  if (!encoder) {
    const child = spawn(
      join(root, 'tract/bin/python'),
      ['-I', fileURLToPath(new URL('./tract.py', import.meta.url)), join(root, 'weights/tract')],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    encoder = { child, busy: false }
    const clear = () => {
      if (encoder?.child === child) encoder = undefined
    }
    child.on('error', clear)
    child.on('close', clear)
    child.stdin.on('error', () => child.kill())
  }
  const job = encoder
  const { child } = job
  job.busy = true
  const fail = () => {
    cleanup()
    if (!res.destroyed && !res.writableEnded) finish(500)
  }
  const timeout = setTimeout(() => child.kill(), 30000)
  function read() {
    const points = child.stdout.read(248 * 4)
    if (!points) return
    cleanup()
    finish(200, points)
  }
  function cleanup() {
    clearTimeout(timeout)
    child.stdout.off('readable', read)
    child.off('close', fail)
    job.busy = false
  }
  child.on('close', fail)
  child.stdout.on('readable', read)
  res.on('close', () => {
    if (!res.writableEnded) {
      if (encoder === job) encoder = undefined
      child.kill()
      cleanup()
    }
  })
  req.pipe(child.stdin, { end: false })
}
export function localEngine(req, res) {
  const finish = (status, body) => {
    if (!res.headersSent) res.writeHead(status, { 'Cache-Control': 'no-store' })
    res.end(body)
  }
  const host = req.headers.host
  if (
    !/^(127\.0\.0\.1|localhost):\d+$/.test(host) ||
    req.headers.origin !== 'http://' + host ||
    req.method !== 'POST' ||
    req.headers['content-type'] !== 'application/octet-stream'
  )
    return finish(403)
  const root = process.env.STVORHY_ENGINES
  const kind = req.headers['x-stvorhy-model']
  if (!Object.hasOwn(scripts, kind)) return finish(400)
  if (!root) return finish(kind === 'list' ? 200 : 404, '[]')
  if (kind === 'tract') return tract(req, res, root, finish)
  if (!(Number(req.headers['content-length']) <= 512 * 1024 * 1024)) return finish(413)
  const fission = kind === 'fission'
  const python = fission && process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
  const script = fission ? './fission.py' : './local-engine.py'
  const child = spawn(
    join(root, scripts[kind], python),
    ['-I', fileURLToPath(new URL(script, import.meta.url)), fission ? 'local' : kind],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  )
  const result = []
  child.on('error', () => finish(500))
  child.stdin.on('error', () => {})
  child.stdout.on('data', (x) => result.push(x))
  res.on('close', () => {
    if (child.exitCode === null) child.kill()
  })
  child.on('close', (code) => {
    if (res.destroyed || res.writableEnded) return
    if (code !== 0) return finish(500)
    // Do not publish an incomplete separation on child failure. Stream the
    // successful parts under HTTP backpressure without a second song-sized PCM.
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': result.reduce((n, chunk) => n + chunk.length, 0),
    })
    Readable.from(result, { objectMode: false }).pipe(res)
  })
  req.pipe(child.stdin)
}
