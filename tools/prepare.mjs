import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('public/runtime', { recursive: true })
for (const ext of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.' + ext
  copyFileSync('node_modules/onnxruntime-web/dist/' + name, 'public/runtime/' + name)
}
copyFileSync('node_modules/@wrinh/ngan/dist/ngan.wasm', 'public/runtime/ngan.wasm')
for (const part of ['dist', 'js']) {
  const dir = 'public/runtime/praat/' + part
  mkdirSync(dir, { recursive: true })
  for (const filename of part === 'dist' ? ['praat.wasm', 'praat.mjs'] : ['classes.mjs', 'praat-wasm.mjs']) {
    copyFileSync('node_modules/praat-wasm/' + part + '/' + filename, dir + '/' + filename)
  }
}
