import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
const local = fileURLToPath(new URL('../vendor/yt-dlp', import.meta.url))
export function youtube(req, res) {
  const id = req.headers['x-video-id']
  function fail(message, status = 400) {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(message)
  }
  if (
    req.method !== 'POST' ||
    !/^[-_a-zA-Z0-9]{11}$/.test(id ?? '') ||
    (req.headers.origin !== 'http://' + req.headers.host &&
      req.headers.origin !== 'https://' + req.headers.host)
  )
    return fail('지원하지 않는 요청입니다.')
  const command = process.env.YT_DLP || (process.platform === 'win32' ? 'python' : 'python3')
  const child = spawn(
    command,
    [
      ...(process.env.YT_DLP ? [] : ['-I', local]),
      '--ignore-config',
      '--js-runtimes',
      'node:' + process.execPath,
      '--no-playlist',
      '--no-progress',
      '--no-simulate',
      '--print',
      'STVORHY_TITLE=%(title)j',
      '--no-cache-dir',
      '--max-filesize',
      '90M',
      '-f',
      req.headers['x-video-only'] === '1'
        ? 'bestvideo[ext=mp4][vcodec^=avc1][height<=480]'
        : 'bestaudio[ext=webm]/bestaudio/best',
      '-o',
      '-',
      'https://www.youtube.com/watch?v=' + id,
    ],
    { timeout: 150000, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  // With -o -, yt-dlp writes the JSON title and warnings to stderr.
  const marker = 'STVORHY_TITLE='
  let title = ''
  createInterface({ input: child.stderr }).on('line', (line) => {
    if (!line.startsWith(marker)) return
    try {
      const value = JSON.parse(line.slice(marker.length))
      if (typeof value === 'string' && value.length <= 256) title = encodeURIComponent(value)
    } catch {
      // Missing metadata must not block a valid audio download.
    }
  })
  const chunks = []
  let length = 0
  res.on('close', () => {
    if (child.exitCode == null) child.kill()
  })
  child.stdout.on('data', (b) => {
    length += b.length
    if (length > 90 * 1024 * 1024) child.kill()
    else chunks.push(b)
  })
  child.on('error', () => fail('Python 3 또는 YT_DLP 실행 경로를 확인하세요.', 503))
  child.on('close', (code) => {
    if (res.writableEnded || res.destroyed) return
    if (code !== 0 || !length)
      return fail(
        '공개 여부와 길이를 확인해 주세요. YouTube에서 접근을 제한한 경우 원본 파일을 사용하세요.',
        422,
      )
    if (title) res.setHeader('X-Video-Title', title)
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(Buffer.concat(chunks))
  })
}
