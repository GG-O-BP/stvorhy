"""Drive the private PCM bridge with the real local Rust model in Playwright tests."""

import base64
import os
from pathlib import Path
import subprocess


def native_separation(page, requests=None):
    """No listener on the network. Keep all test audio in memory on this host."""
    child = None

    def stop(*_):
        nonlocal child
        if child:
            child.stdin.close()
            child.stdout.close()
            child.wait(timeout=20)
            child = None

    def window(pcm):
        nonlocal child
        if child is None:
            binary = Path(os.getenv("CARGO_TARGET_DIR", "target")) / "debug/examples/compare"
            child = subprocess.Popen([binary, "neri", "-"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        data = base64.b64decode(pcm, validate=True)
        assert len(data) == 338247 * 8
        child.stdin.write(data)
        child.stdin.flush()
        result = child.stdout.read(338247 * 4)
        assert len(result) == 338247 * 4, "Neri inference failed"
        if requests is not None and (not requests or requests[-1] != "Neri Ultra v5"):
            requests.append("Neri Ultra v5")
        return base64.b64encode(result).decode("ascii")

    page.expose_function("testNeriWindow", window)
    page.on("close", stop)
    page.add_init_script("""(() => {
      if (!['127.0.0.1','localhost'].includes(location.hostname)) return
      let input = [], output = new Uint8Array(), pos = 0
      window.StvorhySeparation = {
        async postMessage(data) {
          let reply = 'ok'
          if (data instanceof ArrayBuffer) input.push(data)
          else if (data === 'run') {
            const reader = new FileReader()
            const audio = await new Promise(resolve => {
              reader.onload = () => resolve(reader.result.split(',')[1])
              reader.readAsDataURL(new Blob(input))
            })
            input = []
            const pcm = await window.testNeriWindow(audio)
            output = Uint8Array.from(atob(pcm), c => c.charCodeAt(0))
            pos = 0
          } else if (data === 'read') {
            reply = output.slice(pos, pos+262144).buffer
            pos += reply.byteLength
          } else {
            input = []
            if (data === 'close') return
          }
          this.onmessage?.({data: reply})
        }
      }
    })()""")
