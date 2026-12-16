"""Exercise service worker update with a held-open rehearsal and a new offline tab."""

import json
import os
import re
import shutil
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

dist = Path(os.getenv("STVORHY_DIST", "dist")).resolve()
script = (dist / "sw.js").read_text()
version = re.search(r'const version="([^"]+)"', script).group(1)
next_version = version + "-update"
assets = json.loads(script.split("assets=", 1)[1].split(";\n", 1)[0])
mb = round(sum((dist / name.lstrip("/")).stat().st_size for name in assets) / 1e6)


class Server(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(dist), **kwargs)

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != "/sw.js":
            return super().do_GET()
        data = script.replace(version, self.server.current).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with ThreadingHTTPServer(("127.0.0.1", 0), Server) as server, sync_playwright() as pw:
    server.current = version
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium")
    )
    ctx = b.new_context(locale="ko-KR")
    p = ctx.new_page()
    p.goto(url)
    p.get_by_title("환경 설정", exact=True).click()
    install = p.get_by_role("button", name="오프라인 사용 준비")
    expect(install).to_contain_text(f"약 {mb} MB")
    install.click()
    expect(p.get_by_text("오프라인 사용 준비를 마쳤습니다.")).to_be_visible(
        timeout=60000
    )
    p.wait_for_function("!!navigator.serviceWorker.controller")
    assert p.evaluate("caches.keys()") == [version]
    server.current = next_version
    # Poll the worker itself. A Promise returned by an async predicate can
    # satisfy Playwright's truthiness check before installation finishes.
    registration = p.evaluate_handle("navigator.serviceWorker.ready")
    registration.evaluate("async reg => { await reg.update() }")
    p.wait_for_function(
        "reg => reg.waiting?.state === 'installed'", arg=registration, timeout=60000
    )
    registration.dispose()
    waiting = p.get_by_text("업데이트를 저장했습니다.", exact=False)
    expect(waiting).to_be_visible()
    install.click()
    expect(waiting).to_be_visible()
    p.get_by_role("button", name="완료", exact=True).click()
    p.get_by_title("환경 설정", exact=True).click()
    expect(waiting).to_be_visible()
    assert set(p.evaluate("caches.keys()")) == {version, next_version}
    # The old cache and controller are needed until the user closes the session.
    p.close()
    ctx.set_offline(True)
    new = ctx.new_page()
    new.goto(url)
    # The activate event only completes after cache cleanup and clients.claim().
    new.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'")
    assert new.evaluate("caches.keys()") == [next_version]
    new.locator("header .settings").click()
    for code, title in [("ja", "設定"), ("en", "Settings"), ("ko", "환경 설정")]:
        new.locator("#ui-language").select_option(code)
        expect(new.locator("html")).to_have_attribute("lang", code)
        expect(new.locator("#dialog-title")).to_have_text(title)
        assert new.evaluate("fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.ok)")
    new.keyboard.press("Escape")
    new.get_by_role("tab", name="통합", exact=True).click()
    expect(new.locator(".plot canvas")).to_be_visible()
    expect(new.locator(".spectrogram").last).to_be_visible()
    expect(new.locator(".waveform").last).to_be_visible()
    new.get_by_role("tab", name="피치-볼륨", exact=True).click()
    new.get_by_role("button", name="음형·청음", exact=True).click()
    expect(new.get_by_role("heading", name="전문 가수 시범실")).to_be_visible()
    new.locator(".coach-tabs").get_by_role("button", name="오늘", exact=True).click()
    new.locator(".lesson-path summary").filter(has_text="가수와 먼저 부르기").click()
    new.get_by_role("button", name="과정 시범 재생", exact=True).click()
    new.wait_for_function(
        "document.querySelector('.lesson-path audio')?.currentTime>.1"
    )
    new.get_by_role("button", name="과정 시범 일시정지", exact=True).click()
    new.get_by_label("과정 시범 재생 위치").press("End")
    assert new.locator(".lesson-path audio").evaluate(
        "e=>e.duration-e.currentTime<0.05"
    )
    new.locator(".workshop-film summary").first.click()
    new.get_by_role("button", name="수업 영상 재생", exact=True).click()
    new.wait_for_function(
        "document.querySelector('.workshop-film video')?.currentTime>71.2",
        timeout=20000,
    )
    new.locator(".coach-tabs").get_by_role("button", name="곡 연습", exact=True).click()
    new.get_by_label("시와 가곡", exact=True).select_option(index=1)
    new.get_by_role("button", name="낭독 다음 연주 듣기", exact=True).click()
    new.wait_for_function(
        "document.querySelectorAll('.art-compare audio')[1]?.currentTime>.05"
    )
    new.get_by_role("button", name="첫 구절과 반주 열기", exact=True).click()
    expect(new.locator("body")).to_contain_text(
        "Il pleure dans mon cœur · 첫 구절", timeout=16000
    )
    print(
        "Offline cache size, staged update, cache cleanup and offline restart OK",
        mb,
        "MB",
    )
    b.close()
    server.shutdown()
