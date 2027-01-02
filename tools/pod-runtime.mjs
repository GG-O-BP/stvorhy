// This adapter is bundled only for the one-song Linux Pod.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { InferenceSession } from 'onnxruntime-node'

const models = __POD_MODELS__
const local = process.env.STVORHY_TEST_MODELS
let cpuOnly = Boolean(local) || process.env.STVORHY_POD_CPU === '1'
export function usePodCpu() {
  cpuOnly = true
}

async function load(path) {
  const entry = models[path]
  if (!entry) throw Error('Unknown model')
  // The two singers run in separate Node processes on the same disposable Pod.
  // Share verified model bytes only. Never reuse a singer's frames or predictions.
  const cache = !local && process.env.STVORHY_POD_CACHE && 'model-' + entry.sha
  let bytes = local ? await readFile(local + path) : cache ? await readFile(cache).catch(() => null) : null
  const download = !bytes
  if (!bytes) {
    for (let attempt = 0; ; attempt++) {
      let response
      try {
        response = await fetch(entry.url, { signal: AbortSignal.timeout(60000) })
        if (!response.ok) throw Error('Model download')
        bytes = new Uint8Array(await response.arrayBuffer())
        break
      } catch (error) {
        if (
          attempt >= 2 ||
          (response && !response.ok && response.status < 500 && ![408, 429].includes(response.status))
        )
          throw error
        await delay(500 * (attempt + 1))
      }
    }
  }
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha) throw Error('Model digest')
  if (download && cache) await writeFile(cache, bytes)
  return bytes
}

export const packRoot = '/runtime/engines/'
export const loadPack = (path) => session(packRoot + path + '.onnx')
export async function session(path) {
  return InferenceSession.create(await load(path), {
    executionProviders: cpuOnly ? ['cpu'] : ['cuda', 'cpu'],
    intraOpNumThreads: 4,
    logSeverityLevel: 3,
  })
}
