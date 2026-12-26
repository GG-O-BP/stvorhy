import { prepareSeparators } from './tauri-models.mjs'
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileHash } from './file-hash.mjs'

function generate(path, text) {
  if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text)
}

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
const fft = readFileSync('node_modules/pffft-ng/dist/pffft-ng-f32.wasm')
generate('src/audio/pffft.generated.ts', 'export default "' + fft.toString('base64') + '"\n')
for (const ext of ['mjs', 'wasm']) {
  const name = 'ort-wasm-simd-threaded.asyncify.' + ext
  copyFileSync('node_modules/onnxruntime-web/dist/' + name, 'public/runtime/' + name)
}
copyFileSync('node_modules/rubberband-wasm/dist/rubberband.wasm', 'public/runtime/rubberband.wasm')

// Optional models are installed explicitly, never fetched on a lesson device.
// Take and CSV provenance must identify the shipped app. The npm package
// and Rust crate have their own development versions.
const version = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version
if (typeof version !== 'string' || !version.trim()) throw Error('Missing application version')
const modelVersions = {}
for (const name of ['swift-f0', 'rmvpe', 'fcpe', 'mamba_b', 'mftfa_b']) {
  const path = 'public/models/' + name + '.onnx'
  if (existsSync(path)) modelVersions[name] = fileHash(path).slice(0, 12)
}
const packs = JSON.parse(readFileSync('tools/engine-packs.json', 'utf8'))
const enabled = Object.keys(packs).filter((name) =>
  Object.keys(packs[name].files).every((file) => existsSync('public/runtime/engines/' + name + '/' + file)),
)
if (existsSync('public/runtime/engines/gt/techniques.onnx')) enabled.push('gt')
generate(
  'src/audio/installed.generated.ts',
  'export const installed = new Set<string>(' +
    JSON.stringify(enabled) +
    ')\n' +
    'export const appVersion = ' +
    JSON.stringify(version) +
    '\nexport const modelVersions:Record<string,string> = ' +
    JSON.stringify(modelVersions) +
    '\n',
)

if (process.env.TAURI_ENV_PLATFORM) prepareSeparators(process.env.TAURI_ENV_PLATFORM)
