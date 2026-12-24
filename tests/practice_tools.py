"""Navigate every tool from an isolated profile with no external recordings."""

import os
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")
errors = []
overflow = []
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        permissions=["microphone", "camera"],
        service_workers="block",
    )
    p.set_default_timeout(4200)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)

    def click(name):
        p.get_by_role("button", name=name, exact=True).click()

    def shot(name):
        if shots:
            p.wait_for_timeout(230)
            p.screenshot(path=Path(shots) / (name + ".png"))

    def find(code):
        field = p.locator(".tool-search input")
        if not field.count():
            p.locator(".tool-space .tool-head").first.get_by_role("button", name="도구 찾기").click()
        field.fill(code)
        expect(p.locator(".tool-links button")).to_have_count(1)
        field.press("Enter")
        panel = p.locator(f'[data-tool="{code}"]')
        expect(panel.locator("h3").first).to_be_visible()
        assert errors == [], (code, errors)
        return panel

    for width, height in [(320, 640), (390, 844), (1380, 910)]:
        p.set_viewport_size({"width": width, "height": height})
        if width == 390:
            click("트레이닝")
            click("합성 예시 열기")
            click("오늘")
            shot("entry")
            p.locator("dialog").get_by_role("button", name="도구 찾기", exact=True).click()
        else:
            p.locator(".studio").wait_for()
            if width == 1380:
                for _ in range(2):
                    p.locator(".record-btn").click()
                    expect(p.locator(".record-btn.recording")).to_be_visible()
                    p.wait_for_timeout(2600)
                    p.locator(".record-btn").click()
                    p.wait_for_timeout(400)
                p.locator(".quick-search").click()
            else:
                p.keyboard.press("Control+k")
        field = p.locator(".tool-search input")
        field.fill("")
        expect(p.locator(".tool-links button")).to_have_count(96 + 144 - 12 + 2)
        assert p.locator(".tool-links button[data-open]").evaluate_all(
            "(rows) => rows.filter(row => /^[A-L]0[1-8]$/.test(row.dataset.open)).length"
        ) == 96
        shot("finder-" + str(width))
        for group in "ABCDEFGHIJKL":
            for n in range(1, 9):
                code = group + "0" + str(n)
                try:
                    panel = find(code)
                    expect(panel.locator("h3").first).to_be_focused()
                    assert "NaN" not in panel.inner_text() and "Infinity" not in panel.inner_text(),code
                    issues = panel.evaluate("""el => {
                        const clip = el.closest('.sheet').getBoundingClientRect()
                        return [el,...el.querySelectorAll("button,select,input,img,video,audio,svg,canvas,textarea,summary")]
                          .filter(e=>{ const r=e.getBoundingClientRect();return r.width>0 && (r.left<clip.left-2 || r.right>clip.right+2) })
                          .map(e=>e.tagName + " " + e.textContent.slice(0,35))
                    }""")
                    if issues:
                        overflow.append((width, code, issues))
                    if code in ("A04","B02","D02","F03","G04","K06","L03"):
                        shot(code + "-" + str(width))
                except Exception:
                    print(width,code,errors,flush=True)
                    shot("error")
                    raise
            print(width,group,flush=True)
        p.keyboard.press("Escape")
        expect(p.locator("dialog[open]")).to_have_count(0)
    assert errors == [], errors
    assert overflow == [], overflow
    b.close()
