import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { modelPart, modelPartSize } from './src/audio/modelParts.ts'
import { instructions, koreanInstructions } from './src/coach/next/usage.ts'
import { localEngine } from './tools/local-engine.mjs'
import { stageWatch } from './tools/stage-watch.mjs'
import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { youtube } from './tools/youtube.mjs'

// Only the Android bundle needs small responses across the Java bridge.
// Use the same size table for the main page and all model workers.
function androidModels(): Plugin {
  const sizes: Record<string, number> = {}
  return {
    name: 'stvorhy-android-models',
    apply: 'build',
    config() {
      if (!process.env.TAURI_ENV_PLATFORM?.startsWith('android')) return
      for (const file of readdirSync('public/models')) {
        if (!file.endsWith('.onnx')) continue
        const path = '/models/' + file
        const size = statSync('public' + path).size
        if (size > modelPartSize) sizes[path] = size
      }
      return { define: { __ANDROID_MODEL_SIZES__: JSON.stringify(sizes) } }
    },
    writeBundle({ dir }) {
      for (const [path, size] of Object.entries(sizes)) {
        const target = join(dir!, path)
        const bytes = readFileSync(target)
        if (bytes.length !== size) throw Error('Model changed during build: ' + path)
        for (let i = 0; i < size; i += modelPartSize)
          writeFileSync(modelPart(target, i), bytes.subarray(i, i + modelPartSize))
        unlinkSync(target)
      }
    },
  }
}

// Vite builds each module worker independently. Share immutable ES modules,
// never live sessions, FFT plans, or the memory of different input streams.
const modules = new Map<string, string>()
function audioModules(emit: boolean): Plugin {
  return {
    name: 'stvorhy-shared-audio-modules',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      if (!emit && modules.size) return
      for (const [id, name, path] of [
        ['./pffft.generated.ts', 'pffft', 'src/audio/pffft.generated.ts'],
        ['onnxruntime-web/wasm', 'ort.wasm', 'node_modules/onnxruntime-web/dist/ort.wasm.min.mjs'],
        ['onnxruntime-web/webgpu', 'ort.webgpu', 'node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs'],
      ]) {
        const source = readFileSync(path, 'utf8')
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 16)
        const fileName = `assets/${name}-${hash}.js`
        modules.set(id, fileName)
        if (emit) this.emitFile({ type: 'asset', fileName, source })
      }
    },
    resolveId(id) {
      const module = modules.get(id)
      if (module) return { id: '/' + module, external: 'absolute' }
    },
    transformIndexHtml() {
      // The recording module imports the FFT synchronously at startup.
      const fft = modules.get('./pffft.generated.ts')!
      return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: '/' + fft } }]
    },
  }
}
const server = {
  headers: {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  },
  watch: { ignored: ['**/.dev/**', '**/target/**', '**/src-tauri/**', '**/.venv/**', '**/release/**'] },
  port: 1420,
  strictPort: true,
  host: process.env.TAURI_DEV_HOST || '127.0.0.1',
}
export default defineConfig({
  envPrefix: ['VITE_', 'TAURI_ENV_PLATFORM'],
  optimizeDeps: {
    // Keep the standalone WASM next to its ES module in development.
    exclude: ['signalsmith-stretch-js'],
    include: ['onnxruntime-web/webgpu', 'onnxruntime-web/wasm', '@wrinh/ngan', 'fft.js', 'mediabunny'],
  },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] },
  plugins: [
    react(),
    androidModels(),
    audioModules(true),
    {
      // Only the action column belongs in the lazy help panel. Keep chapter
      // notes, links, and test descriptions in the standalone guides.
      name: 'stvorhy-tool-help',
      resolveId(id) {
        if (id === 'virtual:stvorhy-tool-help') return '\0' + id
      },
      load(id) {
        if (id !== '\0virtual:stvorhy-tool-help') return
        const text = ['practice-tools', 'next-tools'].map((name) => {
          const file = fileURLToPath(new URL('./docs/' + name + '.ko.md', import.meta.url))
          this.addWatchFile(file)
          return readFileSync(file, 'utf8')
        })
        const actions = koreanInstructions(text.join('\n'))
        if (
          Object.keys(actions).length !== Object.keys(instructions).length ||
          Object.keys(instructions).some((key) => !actions[key])
        ) {
          this.error('Missing or unknown practice instructions.')
        }
        return 'export default ' + JSON.stringify(actions)
      },
    },
    {
      name: 'stvorhy-language-startup',
      apply: 'build',
      transformIndexHtml(_html, { bundle, path }) {
        if (path !== '/index.html') return
        // A module preload fetches the entry, but does not run locale detection.
        const entry = Object.values(bundle ?? {}).find(
          (chunk) => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/i18n/startup.ts'),
        )
        if (!entry) return
        return [
          {
            tag: 'script',
            attrs: { type: 'module', async: true, crossorigin: true, src: '/' + entry.fileName },
            injectTo: 'head-prepend',
          },
        ]
      },
    },
    {
      name: 'stvorhy-audio',
      configureServer(s) {
        s.middlewares.use('/api/youtube', youtube)
        s.middlewares.use('/api/engines', localEngine)
        s.middlewares.use('/api/stage-outputs', stageWatch)
      },
      configurePreviewServer(s) {
        s.middlewares.use('/api/youtube', youtube)
        s.middlewares.use('/api/engines', localEngine)
        s.middlewares.use('/api/stage-outputs', stageWatch)
      },
    },
  ],
  server,
  preview: { ...server, port: 1421 },
  worker: {
    format: 'es',
    plugins: () => [audioModules(false)],
    rolldownOptions: {
      output: {
        // Ngan's default URL and the explicit offline fetch use the same binary.
        assetFileNames: ({ names }) =>
          names.includes('ngan.wasm') ? 'runtime/ngan.wasm' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', 'processing.html', 'src/i18n/startup.ts'] },
  },
})
