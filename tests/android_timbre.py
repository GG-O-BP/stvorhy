"""Check the shipped style worker with a declined Android timbre call, no microphone."""
import os
import shutil
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


worker, = Path("dist/assets").glob("inference.worker-*.js")
url = os.environ.get("STVORHY_URL", "http://127.0.0.1:1421")
assert urlparse(url).hostname in ("localhost", "127.0.0.1", "::1")
with sync_playwright() as w:
    browser = w.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"))
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    result = page.evaluate(
        """async path => {
          async function classify(mode, init='style') {
            const worker = new Worker(path, {type: 'module'})
            const {port1, port2} = new MessageChannel()
            const calls = []
            port1.onmessage = ({data}) => {
              calls.push([data.length, Math.max(...data)])
              port1.postMessage(mode === 'accepted' ? {belt: .3, breathy: .4} : null)
            }
            function request(message, transfer = []) {
              return new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error(mode + ' timeout')), 30000)
                worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)) }
                worker.onmessage = ({data}) => {
                  clearTimeout(timer)
                  if (data.error) reject(new Error(mode + ' worker error'))
                  else resolve(data)
                }
                worker.postMessage(message, transfer)
              })
            }
            try {
              const started = await (mode === 'local' ? request({init})
                : request({init,native:port2},[port2]))
              if (!started.ready) throw new Error('Missing ready')
              if (init === 'voice' && !(started.pitch && started.style)) throw new Error('Missing voice model')
              const frames = []
              for (const run of [1,2]) {
                const pcm = new Float32Array(15435)
                for (let i=0;i<pcm.length;i++)
                  pcm[i] = .28*Math.sin((run===1?330:220)*i*Math.PI*2/44100) + .08*Math.cos(2*Math.PI*440*i/44100)
                const response = await request({run,end:run,pcm},[pcm.buffer])
                if (response.run !== run || response.end !== run) throw new Error('Lost run')
                const {belt, breathy} = response.ai.timbre
                if (![belt,breathy].every(Number.isFinite)) throw new Error('No scores')
                frames.push([belt,breathy])
              }
              return {calls,frames}
            } finally {
              worker.terminate()
              port1.close()
              port2.close()
            }
          }
          return {local:await classify('local'), fallback:await classify('fallback'),
                  accepted:await classify('accepted'), shared:await classify('accepted','voice'),
                  sharedFallback:await classify('fallback','voice')}
        }""",
        "/assets/" + worker.name,
    )
    browser.close()
    assert not errors, errors
    local = result["local"]
    fallback = result["fallback"]
    assert local["calls"] == [] and local["frames"][0] != local["frames"][1]
    assert len(fallback["calls"]) == 1
    assert all(n == 9 * 512 and peak > 0 for n, peak in fallback["calls"])
    for expected, actual in zip(local["frames"], fallback["frames"], strict=True):
        assert all(abs(x - y) < 1e-6 for x, y in zip(expected, actual, strict=True))
    assert result["accepted"]["frames"] == [[.3, .4], [.3, .4]]
    assert len(result["accepted"]["calls"]) == 2
    assert result["shared"] == result["accepted"]
    assert result["sharedFallback"] == fallback
    print("Android model handoff, first and subsequent local timbre estimates OK", fallback["frames"])
