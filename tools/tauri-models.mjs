// Tauri loads these locally at runtime. Keep the web distribution and APK
// free of duplicate weights. The build tool checks both source and pack.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export function prepareSeparators() {
  const args = ['tools/separation-models.py']
  const child = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), args, {
    stdio: 'inherit',
  })
  if (child.error) throw child.error
  if (child.status !== 0) throw Error('Separation weights could not be prepared')
}

export function embedSeparators(platform) {
  if (!platform || /^(android|ios)/.test(platform)) return
  mkdirSync('dist/separation', { recursive: true })
  const size = 16 * 1024 * 1024
  const bytes = readFileSync('src-tauri/weights/neri/neri.bin')
  for (let i = 0; i < bytes.length; i += size)
    writeFileSync('dist/separation/neri.' + i / size + '.bin', bytes.subarray(i, i + size))
}
