import { embedSeparators } from './tauri-models.mjs'
// Only shipped, immutable application resources belong in Cache Storage.
import { fileHash } from './file-hash.mjs'
import { byteRange } from './byte-range.mjs'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile() && x.name !== 'sw.js')
  .map((x) => join(x.parentPath, x.name).split(sep).slice(1).join('/'))
  .sort()
// Use the same list the service worker will cache, including local teaching examples.
const size = files.reduce((sum, file) => sum + statSync(join('dist', file)).size, 0)
const index = 'dist/index.html'
const html = readFileSync(index, 'utf8').replace(/<meta name="offline-mb" content="\d+">/, '')
writeFileSync(
  index,
  html.replace('</head>', `<meta name="offline-mb" content="${Math.round(size / 1e6)}"></head>`),
)
const hash = createHash('sha256')
const resources = {}
for (const file of files) {
  const digest = fileHash(join('dist', file))
  hash.update(file).update(digest)
  // Vite already fingerprints assets. Version the other local resources
  // by content so two releases can coexist during a lesson.
  if (file.includes('/') && !file.startsWith('assets/')) resources['/' + file] = digest
}
// Module preload entries include shared runtime chunks. A warm tab can still
// run when one of them has been evicted, so check the next cold start as well.
const entryFiles = [
  ...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:css|js))"/g)].map((v) => v[1])),
]
if (!entryFiles.length) throw Error('Missing offline entry scripts')
const code =
  'const entryFiles=' +
  JSON.stringify(entryFiles) +
  ';\n' +
  byteRange.toString() +
  '\n' +
  readFileSync('tools/service-worker.js', 'utf8')
const keys = JSON.stringify(resources)
const version = hash.update(keys).update(code).digest('hex').slice(0, 20)
writeFileSync(
  'dist/sw.js',
  'const version="stvorhy-' +
    version +
    '", assets=' +
    JSON.stringify(files.map((x) => '/' + x)) +
    ';\nconst resources=' +
    keys +
    ';\n' +
    code,
)

embedSeparators(process.env.TAURI_ENV_PLATFORM)
