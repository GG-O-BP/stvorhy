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

// Keep one synchronous SIMD module per worker. Audio callbacks cannot wait for
// fetch, and the same transform is exercised by the Node signal tests.
import { readFileSync, writeFileSync } from 'node:fs'
const fft = readFileSync('node_modules/pffft-ng/dist/pffft-ng-f32.wasm')
writeFileSync('src/audio/pffft.generated.ts', 'export default "' + fft.toString('base64') + '"\n')
for (const ext of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.asyncify.' + ext
  copyFileSync('node_modules/onnxruntime-web/dist/' + name, 'public/runtime/' + name)
}
copyFileSync('node_modules/rubberband-wasm/dist/rubberband.wasm', 'public/runtime/rubberband.wasm')

// Optional models are installed explicitly, never fetched on a lesson device.
import { existsSync } from 'node:fs'
const packs = JSON.parse(readFileSync('tools/engine-packs.json', 'utf8'))
const enabled = Object.keys(packs).filter((name) =>
  Object.keys(packs[name].files).every((file) => existsSync('public/runtime/engines/' + name + '/' + file)),
)
if (existsSync('public/runtime/engines/gt/techniques.onnx')) enabled.push('gt')
writeFileSync(
  'src/audio/installed.generated.ts',
  'export const installed = new Set<string>(' + JSON.stringify(enabled) + ')\n',
)
