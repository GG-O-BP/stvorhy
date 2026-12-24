import { localEngine } from './local-engine.mjs'
import { stageWatch } from './stage-watch.mjs'
// Runs with Node alone and a prebuilt dist/ directory. Never expose the workspace.
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname } from 'node:path'
import { byteRange } from './byte-range.mjs'
import { youtube } from './youtube.mjs'

const types = {
  '.js': 'text/javascript',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
}
const port = 1421
const origin = 'http://127.0.0.1:' + port
const base = new URL('../dist/', import.meta.url)
const server = createServer((req, res) => {
  const finish = (code) => {
    res.writeHead(code)
    res.end()
  }
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) return finish(403)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-cache')
  if (req.url === '/api/stage-outputs') return stageWatch(req, res)
  if (req.url === '/api/engines') return localEngine(req, res)
  if (req.url === '/api/youtube') return youtube(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') return finish(405)
  const path = req.url.split('?')[0]
  if (!/^\/[a-zA-Z0-9_./-]*$/.test(path) || path.includes('..') || path.includes('//')) return finish(400)
  const file = fileURLToPath(new URL(path === '/' ? 'index.html' : path.slice(1), base))
  const info = statSync(file, { throwIfNoEntry: false })
  if (!info?.isFile()) return finish(404)
  // Vite fingerprints its bundles. Keep unversioned models and WASM
  // revalidatable across upgrades without streaming them to each new worker.
  if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'max-age=31536000, immutable')
  else if (!req.headers.range) {
    const tag = `W/"${info.size}-${info.mtimeMs}-${info.ctimeMs}"`
    res.setHeader('ETag', tag)
    if (req.headers['if-none-match'] === tag) return finish(304)
  }
  res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
  res.setHeader('Content-Length', info.size)
  const media = /\.(?:wav|webm)$/.test(file)
  if (media) res.setHeader('Accept-Ranges', 'bytes')
  if (req.method === 'HEAD') return finish(200)
  const range = media ? byteRange(req.headers.range, info.size) : undefined
  if (range) {
    res.writeHead(range.status, range.headers)
    if (range.status === 416) return res.end()
  }
  createReadStream(file, range ? { start: range.start, end: range.end } : undefined)
    .on('error', () => res.destroy())
    .pipe(res)
})
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? '이미 실행 중인 연습실을 확인하세요. ' + origin : e.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => console.log('Stvorhy 보컬 연습실  ' + origin + '  (Ctrl+C 종료)'))
