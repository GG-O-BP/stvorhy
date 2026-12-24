"""Linux Chrome, local Light model and fake 220 Hz input. Report sampled renderer costs."""
import argparse
import json
import time
from pathlib import Path

from live_backing import MOBILE, demo, dry_take, install_light


def renderer_cost(client):
    pss, cpu = 0, 0
    for process in client.send("SystemInfo.getProcessInfo")["processInfo"]:
        if process["type"] != "renderer":
            continue
        cpu += process["cpuTime"]
        try:
            lines = Path(f"/proc/{process['id']}/smaps_rollup").read_text().splitlines()
        except FileNotFoundError:
            continue
        pss += sum(int(line.split()[1]) for line in lines if line.startswith("Pss:"))
    if not pss:
        raise RuntimeError("Renderer PSS unavailable. Check local /proc access.")
    return pss // 1024, cpu


def run(root, duration):
    with demo(390, 844, **MOBILE) as a:
        p = a.p
        p.add_init_script("""{
          Object.defineProperty(navigator, 'hardwareConcurrency', {value:4})
          Object.defineProperty(navigator, 'deviceMemory', {value:2})
          window.strikes = 0
          window.workers = []
          const start = OscillatorNode.prototype.start
          OscillatorNode.prototype.start = function(...args) {
            if (this.type === 'custom') strikes++
            return start.apply(this, args)
          }
          window.Worker = class extends Worker {
            constructor(url, opts) {
              super(url, opts)
              workers.push(url.toString().split('/').pop().split('-')[0])
            }
          }
        }""")
        p.reload()
        install_light(a, root)
        p.wait_for_timeout(250)
        client = p.context.browser.new_browser_cdp_session()
        p.context.new_cdp_session(p).send("HeapProfiler.collectGarbage")
        idle, cpu = renderer_cost(client)
        a.button("반주와 녹음").click()
        start, peak = time.monotonic(), idle
        while time.monotonic() - start < duration:
            pss, last = renderer_cost(client)
            peak = max(peak, pss)
            p.wait_for_timeout(200)
        band = p.locator(".band-control").text_content()
        notes, workers = p.evaluate("[strikes, workers]")
        assert band == "Light" and notes > 0, (band, notes)
        a.button("녹음 중지").click()
        dry_take(a)
        print(json.dumps(dict(idleMiB=idle, peakMiB=peak, cpuSeconds=round(last-cpu, 2),
                              notes=notes, workers=workers, recorded=a.takes()[0]["cond"]["range"])))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache", type=Path, help="local engine-packs directory holding nano-light")
    cli.add_argument("--seconds", type=int, default=14)
    args = cli.parse_args()
    if args.seconds < 1:
        cli.error("--seconds must be positive")
    run(args.cache, args.seconds)
