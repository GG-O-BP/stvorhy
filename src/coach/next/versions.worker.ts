import { versionSlots, type Version } from './versions.ts'
self.onmessage = ({ data }: { data: { a: Version; b: Version } }) => {
  try {
    postMessage({ slots: versionSlots(data.a, data.b) })
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
