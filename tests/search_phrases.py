"""N123. Exercise every public search phrase in all three interface languages."""
import json
from pathlib import Path
import subprocess

from next_driver import demo

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = [("ko-KR", 320, 640), ("en-US", 740, 390), ("ja-JP", 430, 802)]


def check():
    paths = json.loads(subprocess.check_output([
        "node", "--experimental-strip-types", "--input-type=module", "-e",
        "import { paths } from './src/coach/next/searchPaths.ts'; console.log(JSON.stringify(paths))",
    ], cwd=ROOT))
    for index, (locale, width, height) in enumerate(VIEWPORTS):
        with demo(width, height, permissions=[], locale=locale, reduced_motion="reduce") as app:
            page = app.p
            page.evaluate("""() => {
                window.requestedMic = 0
                navigator.mediaDevices.getUserMedia = () => {
                    window.requestedMic++
                    throw Error('Search requested microphone access')
                }
            }""")
            page.keyboard.press("Control+k")
            results = page.locator(".search-routes")
            seen = set()
            for group in paths:
                expected = group["heading"].split("|")[index]
                for word in group["queries"]:
                    app.search.fill(word)
                    title, tools, fits = results.evaluate("""panel => [
                        panel.querySelector('h3').textContent,
                        [...panel.querySelectorAll('[data-open]')].map(b => b.dataset.open),
                        panel.scrollWidth <= panel.clientWidth + 1
                    ]""")
                    assert (title, tools, fits) == (expected, group["tools"], True), (
                        locale, word, title, tools, fits)
                    assert word not in seen, word
                    seen.add(word)
            assert len(seen) >= 222
            assert page.evaluate("window.requestedMic") == 0
            assert not app.takes()
            print("N123", locale, len(seen), "headings, order, width, no microphone request or take OK",
                  flush=True)


if __name__ == "__main__":
    check()
