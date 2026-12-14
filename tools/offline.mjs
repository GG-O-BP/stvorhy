// Only shipped, immutable application resources belong in Cache Storage.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile() && x.name !== 'sw.js')
  .map((x) => join(x.parentPath, x.name).split(sep).slice(1).join('/'))
  .sort()
const hash = createHash('sha256')
for (const file of files) hash.update(file).update(readFileSync(join('dist', file)))
const code = readFileSync('tools/service-worker.js', 'utf8')
const version = hash.update(code).digest('hex').slice(0, 20)
writeFileSync(
  'dist/sw.js',
  'const version="stvorhy-' +
    version +
    '", assets=' +
    JSON.stringify(files.map((x) => '/' + x)) +
    ';\n' +
    code,
)
