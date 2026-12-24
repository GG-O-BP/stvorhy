import { saveFile } from '../../audio/io.ts'
import type { Song } from '../../audio/core.ts'
import { putAsset } from '../../history.ts'
import { unpack } from '../transfer.ts'
import type { Session } from '../session.ts'
import type { Assignment } from '../book.ts'
import type { LogItem } from '../tools/log.ts'
import { isolatedTask, taskMaterial } from '../tools/teaching.ts'

// All recipient files are rebuilt and validated in isolation. Local aliases
// never enter the files. Switching profiles or revoking consent cancels the batch.
export async function deliver(
  c: Session,
  copies: Assignment[],
  song: Song,
  entries: LogItem[],
  valid: () => boolean,
  name = 'assignments.zip',
) {
  const profile = c.profile
  const active = () => c.profile === profile && valid()
  const assets: string[] = []
  let linked = false
  if (!copies.length || copies.length !== entries.length) return false
  try {
    const files: Record<string, Uint8Array> = {}
    for (const [i, t] of copies.entries()) {
      if (!active()) return false
      const bytes = await isolatedTask(t, song)
      await unpack(bytes)
      files['assignment-' + (i + 1) + '.stv'] = bytes
      if (!active()) return false
      await putAsset(profile, t.id, taskMaterial(song))
      assets.push(t.id)
    }
    const { zipSync } = await import('fflate')
    if (!active()) return false
    const blob = zipSync(files, { level: 0 })
    if (!c.update({ tasks: [...copies, ...c.book.tasks], entries: [...entries, ...(c.book.entries ?? [])] }))
      return false
    linked = true
    await saveFile(name, blob, 'application/zip')
    return true
  } finally {
    if (!linked) await Promise.all(assets.map((id) => putAsset(profile, id, null)))
  }
}
