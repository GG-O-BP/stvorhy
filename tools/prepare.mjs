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

if (process.env.TAURI_ENV_PLATFORM) prepareSeparators()

// Package the same pitch, frame and lyrics code for the disposable CUDA host.
// Only the selected graphs and vocabularies are downloaded, with pinned hashes.
const { rolldown } = await import('rolldown')
const { gzipSync } = await import('node:zlib')
const { resolve } = await import('node:path')
const root =
  'https://raw.githubusercontent.com/GG-O-BP/stvorhy/9ed1d2c1a958ac5dcb089b676fc19789605af66b/public'
const models = {}
for (const [, sha, path] of readFileSync('MODELS.sha256', 'utf8').matchAll(
  /^(\w+)  public(\/models\/\S+)$/gm,
))
  models[path] = { sha, url: root + path }
const optional = enabled.filter((name) => ['game', 'zipa-ns', 'zipa-large', 'ko-stream'].includes(name))
for (const name of optional)
  for (const [file, sha] of Object.entries(packs[name].files))
    models['/runtime/engines/' + name + '/' + file] = { sha, url: packs[name].url + file }
const pod = await rolldown({
  input: 'tools/pod-analysis.mjs',
  platform: 'node',
  external: ['onnxruntime-node'],
  transform: { define: { __POD_MODELS__: JSON.stringify(models) } },
  plugins: [
    {
      name: 'pod-inference',
      resolveId(id) {
        if (id === 'onnxruntime-web/wasm') return { id: 'onnxruntime-node', external: true }
        if (id === './runtime.ts') return resolve('tools/pod-runtime.mjs')
        if (id === './mix.ts' || id === './installed.generated.ts') return '\0' + id
      },
      load(id) {
        if (id === '\0./mix.ts') return 'export function stretch(){throw Error("import only")}'
        if (id === '\0./installed.generated.ts')
          return 'export const installed = new Set(' + JSON.stringify(optional) + ')'
      },
    },
  ],
})
const { output } = await pod.generate({
  format: 'cjs',
  intro: 'globalThis.self = globalThis;',
  minify: true,
  codeSplitting: false,
})
await pod.close()
if (output.length !== 1 || output[0].type !== 'chunk') throw Error('Unexpected Pod bundle')
const payload = gzipSync(output[0].code).toString('base64')
if (payload.length > 125000) throw Error('Pod analysis bundle too large')
generate('src/audio/pod.generated.ts', 'export default "' + payload + '"\n')
