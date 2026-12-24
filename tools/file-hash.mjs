// The largest checkpoints exceed 90 MiB. Both build steps hash every byte,
// reusing one bounded buffer even for long lists of optional packages.
import { createHash } from 'node:crypto'
import { closeSync, openSync, readSync } from 'node:fs'

const chunk = Buffer.allocUnsafe(1024 * 1024)
export function fileHash(path) {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    for (;;) {
      const count = readSync(fd, chunk)
      if (!count) return hash.digest('hex')
      hash.update(chunk.subarray(0, count))
    }
  } finally {
    closeSync(fd)
  }
}
