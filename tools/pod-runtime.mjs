// This adapter is bundled only for the one-song Linux Pod.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { InferenceSession } from 'onnxruntime-node'

const models = __POD_MODELS__
const download = globalThis.fetch
const local = process.env.STVORHY_TEST_MODELS
let cpuOnly = Boolean(local)
export function usePodCpu() {
  cpuOnly = true
}

async function load(path) {
  const entry = models[path]
  if (!entry) throw Error('Unknown model')
  const bytes = local
    ? await readFile(local + path)
    : await download(entry.url, { signal: AbortSignal.timeout(120000) }).then(async (response) => {
        if (!response.ok) throw Error('Model download')
        return new Uint8Array(await response.arrayBuffer())
      })
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha) throw Error('Model digest')
  return bytes
}

// Text vocabularies in the recognition worker use the same pinned manifest.
globalThis.fetch = async (path) => new Response(await load(path))
export const packRoot = '/runtime/engines/'
export const loadPack = (path) => session(packRoot + path + '.onnx')
export async function session(path) {
  return InferenceSession.create(await load(path), {
    executionProviders: cpuOnly ? ['cpu'] : ['cuda', 'cpu'],
    intraOpNumThreads: 4,
    logSeverityLevel: 3,
  })
}
