import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scripts = {
  list: 'py',
  sub: 'py',
  md: 'py',
  qwen: 'qpy',
  qwen17: 'qpy',
  kara: 'kara',
  stars: 'starsenv',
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
  if (!(Number(req.headers['content-length']) <= 512 * 1024 * 1024)) return finish(413)
  const child = spawn(
    join(root, scripts[kind], 'bin/python'),
    ['-I', fileURLToPath(new URL('./local-engine.py', import.meta.url)), kind],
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
