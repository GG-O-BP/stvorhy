"""Update two actual JP web builds while recording, then use both takes offline.

Pass the previous build's dist directory, followed by the version it put in
recordings (e.g. 0.1.0). Run against trusted, built release files only.
"""
from argparse import ArgumentParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from threading import Thread

import next_driver
from next_driver import demo, expect, UI
from jp_phrase_audio import matching, check_engine


ROOT = Path(__file__).resolve().parents[1]
SHARED = "stvorhy-content-v1"


def build(folder):
    folder = folder.resolve(strict=True)
    worker = (folder / "sw.js").read_text(encoding="utf-8")
    version = re.search(r'const version="([^"]+)"', worker).group(1)
    assets = set(json.loads(worker.split("assets=", 1)[1].split(";\n", 1)[0]))
    assert "/index.html" in assets
    return folder, version, assets | {"/sw.js"}


class Files(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        folder, _, allowed = self.server.build
        path = self.path.split("?", 1)[0]
        if path == "/":
            path = "/index.html"
        file = (folder / path.lstrip("/")).resolve()
        if path not in allowed or not file.is_relative_to(folder) or not file.is_file():
            return self.send_error(404)
        self.directory = str(folder)
        self.path = path
        super().do_GET()

    def do_HEAD(self):
        self.send_error(405)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()


def signatures(page):
    """Compare the stored bytes, not just lesson titles and record counts."""
    return page.evaluate("""async () => {
        const read = req => new Promise((resolve,reject) => {
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
        })
        const db = await read(indexedDB.open('stvorhy'))
        const songs = await read(db.transaction('audio').objectStore('audio').getAll())
        db.close()
        const hash = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),
            n => n.toString(16).padStart(2,'0')).join('')
        const text = x => hash(new TextEncoder().encode(JSON.stringify(x)))
        return await Promise.all(songs.filter(x=>x.student).map(async x=>({
            mic: await hash(x.student.samples), piano: await hash(x.guide.samples),
            reading: await text(x.lyrics), frames: await text(x.student.frames),
            engine: x.student.engine
        })))
    }""")


def exercise(app, server, old, new, prior_version):
    page = app.p
    context = page.context
    worker = page.evaluate_handle("""async () => {
        await navigator.serviceWorker.register('/sw.js')
        return await navigator.serviceWorker.ready
    }""")
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=60000)
    assert set(page.evaluate("caches.keys()")) == {old[1], SHARED}
    app.practice()
    app.button("● 소절 녹음").click()
    recording = page.locator(".record-btn.recording")
    expect(recording).to_be_visible()
    server.build = new
    worker.evaluate("async reg => { await reg.update() }")
    # Installation time varies with cache overlap. The same tab must keep its
    # controller and finish its take, however long the update takes to stage.
    page.wait_for_function("reg => reg.waiting?.state === 'installed'", arg=worker, timeout=65000)
    print("Update waiting. Still recording at the end of installation:", recording.is_visible(), flush=True)
    assert worker.evaluate("reg => reg.active === navigator.serviceWorker.controller && !!reg.waiting")
    assert set(page.evaluate("caches.keys()")) == {old[1], new[1], SHARED}
    expect(app.tool).to_contain_text("다시 부르기", timeout=25000)
    check_engine(app, prior_version)
    before = signatures(page)
    assert len(before) == 1 and prior_version in before[0]["engine"]
    assert worker.evaluate("reg => !!reg.waiting")
    worker.dispose()
    page.close()
    context.set_offline(True)
    server.shutdown()

    page = context.new_page()
    app.p = page
    page.on("pageerror", lambda e: app.errors.append(str(e)))
    page.on("requestfailed", lambda r: print(r.url, r.failure, flush=True))
    page.on("request", lambda r: app.errors.append(r.url)
            if r.url.startswith("http") and not r.url.startswith(next_driver.url) else None)
    page.set_default_timeout(15000)
    page.goto(next_driver.url)
    page.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'")
    assert set(page.evaluate("caches.keys()")) == {new[1], SHARED}
    assert signatures(page) == before
    current = UI(page, app.folder, app.errors)
    current.button("레슨 기록").click()
    page.locator("article.record").get_by_role("button", name="열기", exact=True).click()
    expect(page.locator("article.record")).to_have_count(0)
    check_engine(current, prior_version)
    current.open("JP")
    current.button("▶ 내 녹음").click()
    expect(current.tool.locator(".tool-stop")).to_contain_text("내 녹음")
    current.tool.locator(".tool-stop").click()
    current.button("● 다시 부르기").click()
    expect(page.locator(".record-btn.recording")).to_be_visible()
    expect(current.tool).to_contain_text("다시 부르기", timeout=25000)
    check_engine(current)
    after = signatures(page)
    assert len(after) == 2 and before[0] in after
    current.shot("offline-take")
    print("Mic, piano, reading, timing, frames and version preserved. Offline playback, retry and CSV OK.")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("version", help="Version number recorded by the previous build")
    parser.add_argument("--current", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    old, new = build(args.previous), build(args.current)
    if old[1] == new[1]:
        parser.error("Use two different built versions of the app.")
    print("From", old[1], "to", new[1], flush=True)
    with ThreadingHTTPServer(("127.0.0.1", 0), Files) as server:
        next_driver.url = f"http://127.0.0.1:{server.server_port}/"
        server.build = old
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with demo(390, 844, mic_source=matching, service_workers="allow", keep_context=True) as app:
                exercise(app, server, old, new, "Stvorhy " + args.version)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
