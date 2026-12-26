"""Pass a multi-section local backing track via STVORHY_SONG."""

import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    p = b.new_page(locale="ko-KR", viewport=dict(width=390, height=844), service_workers="block")
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "console",
        lambda m: (
            print(m.type, m.text[:180], flush=True)
            if m.type in ("warning", "error")
            else None
        ),
    )
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    file = Path(os.environ["STVORHY_SONG"])
    btn("곡 불러오기").click()
    p.locator("input[type=file]").first.set_input_files(file)
    p.locator("#import-method").select_option("bed")
    btn("불러오기").click()
    expect(p.locator(".now strong")).to_have_text(file.stem, timeout=8000)
    btn("구간·반복").click()
    btn("곡 구조 분석").click()
    p.wait_for_function("!document.querySelector('.loading')", timeout=180000)
    print(p.locator("body").inner_text()[:380], flush=True)
    expect(p.locator(".pulse-count")).to_be_visible(timeout=12000)
    print(
        p.locator(".pulse-count").inner_text(),
        p.locator(".form-map").inner_text(),
        flush=True,
    )
    if os.getenv("STVORHY_SHOTS"):
        p.locator(".form-map").evaluate("e=>e.scrollIntoView({block:'center'})")
        p.wait_for_timeout(230)
        p.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "structure.png")
    assert p.locator(".form-map button").count() >= 3
    assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    p.locator(".form-map button").nth(1).click()
    p.get_by_label("제안 이름").fill("확인한 구절")
    btn("구간 지도에 모두 추가").click()
    btn("구간 지도에 모두 추가").click()
    expect(p.locator(".coach-item").filter(has_text="확인한 구절")).to_have_count(1)
    btn("닫기").click()
    btn("구간·반복").click()
    p.locator(".coach-item").filter(has_text="확인한 구절").locator(
        "button"
    ).first.click()
    expect(p.locator("dialog")).to_be_hidden()
    assert not errors, errors
    b.close()
