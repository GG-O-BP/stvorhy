// Chrome can report a generic "default" output even when PulseAudio silently
// moves a playing stream. Only the local two-output check opens this watch.
// No labels, command arguments, audio or device IDs are accepted or returned.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export function rerouted(event) {
  // Sink activity (idle ↔ playing) and unrelated volume changes are normal.
  return (
    /^Event '(?:new|remove)' on sink #/.test(event) ||
    /^Event '(?:change|new|remove)' on (?:server|card) #/.test(event)
  )
}

let active = 0
export function stageWatch(req, res) {
  const host = req.headers.host
  res.setHeader('Cache-Control', 'no-store')
  const refuse = (code) => {
    res.writeHead(code)
    res.end()
  }
  if (
    !/^(127\.0\.0\.1|localhost):\d+$/.test(host) ||
    req.headers.origin !== 'http://' + host ||
    req.method !== 'POST' ||
    req.headers['x-stvorhy-stage'] !== 'outputs' ||
    req.headers['content-length'] !== '0' ||
    req.headers['transfer-encoding']
  )
    return refuse(403)
  if (
    process.platform !== 'linux' ||
    active >= 2 ||
    (process.env.PULSE_SERVER && !/^(?:unix:)?\//.test(process.env.PULSE_SERVER))
  )
    return refuse(503)

  const watch = spawn('pactl', ['subscribe'], {
    env: { ...process.env, LC_ALL: 'C' },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  active++
  const events = createInterface({ input: watch.stdout })
  // 'subscribe' has no success banner. If unavailable, pactl exits with
  // no stdout. Fail closed both on launch failure and on later termination.
  const ready = setTimeout(() => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
    res.write(Buffer.from([1]))
  }, 200)
  let closed = false
  function stop() {
    if (closed) return
    closed = true
    active--
    clearTimeout(ready)
    events.close()
    if (!watch.killed) watch.kill()
    if (!res.destroyed) {
      if (!res.headersSent) refuse(503)
      else res.end()
    }
  }
  events.on('line', (line) => {
    if (rerouted(line)) stop()
  })
  events.once('error', stop)
  watch.once('error', stop)
  watch.once('close', stop)
  res.once('close', stop)
}
