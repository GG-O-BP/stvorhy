import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { youtube } from './tools/youtube.mjs'
const server = {
  watch: { ignored: ['**/.dev/**', '**/target/**', '**/src-tauri/**', '**/.venv/**', '**/release/**'] },
  port: 1420,
  strictPort: true,
  host: process.env.TAURI_DEV_HOST || '127.0.0.1',
}
export default defineConfig({
  optimizeDeps: {
    // Keep the standalone WASM next to its ES module in development.
    exclude: ['signalsmith-stretch-js'],
    include: ['onnxruntime-web/wasm', 'pitchy', '@wrinh/ngan', 'fft.js', 'mediabunny'],
  },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] },
  plugins: [
    react(),
    {
      name: 'stvorhy-audio',
      configureServer(s) {
        s.middlewares.use('/api/youtube', youtube)
      },
      configurePreviewServer(s) {
        s.middlewares.use('/api/youtube', youtube)
      },
    },
  ],
  server,
  preview: { ...server, port: 1421 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', 'processing.html'] },
  },
})
