// Tauri loads these locally at runtime. Keep the web distribution and APK
// free of desktop-only weights. The build tool checks both source and pack.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export function prepareSeparators(platform) {
  const mobile = /^(android|ios)/.test(platform)
  const args = ['tools/separation-models.py']
  if (mobile) args.push('--mobile')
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
  for (const id of ['neri', 'gabor']) {
    const bytes = readFileSync('src-tauri/weights/' + id + '/' + id + '.bin')
    for (let i = 0; i < bytes.length; i += size)
      writeFileSync('dist/separation/' + id + '.' + i / size + '.bin', bytes.subarray(i, i + size))
  }
}
