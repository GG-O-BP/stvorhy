"""Rotate through local builds, timing new tabs without activating audio."""

import argparse
import json
import shutil

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("rounds", type=int)
parser.add_argument("ports", nargs="+", type=int)
parser.add_argument(
    "--warm",
    action="store_true",
    help="Prime each origin once, then keep the same isolated HTTP cache",
)
args = parser.parse_args()
ports = args.ports
if (
    args.rounds < 1
    or len(set(ports)) != len(ports)
    or any(p not in range(1, 65536) for p in ports)
):
    parser.error("Use at least one round and distinct local ports")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=[
            "--disable-gpu",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
        ],
    )
    options = {
        "locale": "ko-KR",
        "viewport": {"width": 1280, "height": 800},
        "service_workers": "block",
    }
    context = b.new_context(**options) if args.warm else None
    # Complete one unreported round in the same context. Keep the identical
    # measurement order in cold and warm modes, regardless of port count.
    for i in range(-int(args.warm), args.rounds):
        offset = (i // 2) % len(ports)
        group = ports[offset:] + ports[:offset]
        for port in group if i % 2 == 0 else group[::-1]:
            page = context.new_page() if context else b.new_page(**options)
            c = page.context.new_cdp_session(page)
            c.send("Performance.enable")
            page.add_init_script(
                """requestAnimationFrame(function watch() {
                    if (document.querySelector('[title="마이크 모니터링"]:enabled')) {
                        window.ready = performance.now()
                    } else requestAnimationFrame(watch)
                })"""
            )
            page.goto(f"http://127.0.0.1:{port}/")
            page.wait_for_function(
                "window.ready && performance.getEntriesByName('first-contentful-paint').length"
            )
            r = page.evaluate("""() => {
                const es = performance.getEntriesByType('resource').filter(x => x.startTime < ready)
                return {
                    ready,
                    fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
                    resources: es.length,
                    bytes: es.reduce((a, r) => a + r.transferSize, 0),
                    network: Math.max(...es.filter(e => e.name.endsWith('.js')).map(e => e.responseEnd)),
                    dom: performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd
                }
            }""")
            metrics = {
                x["name"]: x["value"] * 1000
                for x in c.send("Performance.getMetrics")["metrics"]
                if x["name"]
                in (
                    "ScriptDuration",
                    "LayoutDuration",
                    "TaskDuration",
                    "RecalcStyleDuration",
                )
            }
            if i >= 0:
                print(
                    json.dumps(
                        {"port": port, "round": i, "warm": args.warm, **r, **metrics}
                    ),
                    flush=True,
                )
            page.close()
    if context:
        context.close()
    b.close()
