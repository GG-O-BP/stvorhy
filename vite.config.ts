import { localEngine } from './tools/local-engine.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { youtube } from './tools/youtube.mjs'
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
  optimizeDeps: {
    // Keep the standalone WASM next to its ES module in development.
    exclude: ['signalsmith-stretch-js'],
    include: ['onnxruntime-web/webgpu', 'onnxruntime-web/wasm', '@wrinh/ngan', 'fft.js', 'mediabunny'],
  },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] },
  plugins: [
    react(),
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
      },
      configurePreviewServer(s) {
        s.middlewares.use('/api/youtube', youtube)
        s.middlewares.use('/api/engines', localEngine)
      },
    },
  ],
  server,
  preview: { ...server, port: 1421 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', 'processing.html', 'src/i18n/startup.ts'] },
  },
})
