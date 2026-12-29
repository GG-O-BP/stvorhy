import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { localEngine } from '../tools/local-engine.mjs'

// Use a local pipe stand-in to
// exercise binary handoff, origin checks and atomic rejection of partial output.
test(
  'desktop model bridge streams complete output and discards failed stems',
  {
    skip: process.platform !== 'linux',
  },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'stvorhy-model-'))
    const old = process.env.STVORHY_ENGINES
    const server = createServer(localEngine)
    try {
      process.env.STVORHY_ENGINES = root
      await mkdir(join(root, 'py/bin'), { recursive: true })
      await writeFile(join(root, 'py/bin/python'), '#!/bin/sh\ncat\n[ "$3" = sub ]\n', { mode: 0o700 })
      await mkdir(join(root, 'fission/bin'), { recursive: true })
      await writeFile(join(root, 'fission/bin/python'), '#!/bin/sh\n[ "$3" = local ] && cat\n', {
        mode: 0o700,
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const addr = server.address()
      assert.ok(addr && typeof addr === 'object')
      const url = 'http://127.0.0.1:' + addr.port
      const pcm = Uint8Array.from({ length: 2 ** 20 + 357 }, (_, i) => i % 251)
      const send = (kind: string, origin = url) =>
        fetch(url, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/octet-stream', 'x-stvorhy-model': kind },
          body: pcm,
        })
      const result = await send('sub')
      assert.equal(result.status, 200)
      assert.equal(result.headers.get('cache-control'), 'no-store')
      assert.equal(Number(result.headers.get('content-length')), pcm.length)
      assert.deepEqual(new Uint8Array(await result.arrayBuffer()), pcm)
      assert.deepEqual(new Uint8Array(await (await send('fission')).arrayBuffer()), pcm)
      assert.equal((await send('fission', 'null')).status, 403)
      const failed = await send('md')
      assert.equal(failed.status, 500)
      assert.equal((await failed.arrayBuffer()).byteLength, 0)
      assert.equal((await send('sub', 'null')).status, 403)
      assert.equal((await send('tract', 'null')).status, 403)
      assert.equal((await send('tract')).status, 413)
    } finally {
      server.close()
      server.closeAllConnections()
      if (old === undefined) delete process.env.STVORHY_ENGINES
      else process.env.STVORHY_ENGINES = old
      await rm(root, { recursive: true, force: true })
    }
  },
)
