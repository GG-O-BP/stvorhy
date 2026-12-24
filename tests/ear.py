"""Compare a wrong interval, transpose and reproduce it without a pitch display."""

import os
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    shots = Path(os.getenv("STVORHY_SHOTS", tmp))
    p = b.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844},
        permissions=["microphone"],
        service_workers="block",
    )
    p.set_default_timeout(9000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.locator("dialog").get_by_label(n, exact=True)

    def num(n, x):
        field(n).fill(str(x))
        p.keyboard.press("Tab")

    def open_sight():
        btn("음형·청음").click()
        btn("이 화면의 도구 찾기").click()
        p.locator(".coach-index").get_by_text("초견 시창").click()

    btn("음형·청음").click()
    expand(p, "청음과 따라 부르기")
    field("문제").select_option(label="화성 간격")
    btn("새 문제 듣기").click()
    btn("12반음").evaluate("e=>e.scrollIntoView({block:'center'})")

    p.screenshot(path=shots / "ear-questions.png")

    def log():
        return p.evaluate(
            "JSON.parse(localStorage.getItem('stvorhy-coach-v1/내 연습')).ear"
        )

    btn("12반음").click()
    if log()["correct"] == 1:
        btn("새 문제 듣기").click()
        btn("12반음").click()
    first = log()["recent"][0]
    assert first["chosen"] == 12 and first["mode"] == "화성 간격"
    expect(p.locator(".ear-result")).to_contain_text("내 선택")
    btn("내가 고른 소리 듣기").click()
    btn("문제의 소리 듣기").click()
    btn("두 음을 차례로 듣기").click()
    for width, height in [(320, 640), (390, 844), (844, 390), (1380, 910)]:
        p.set_viewport_size({"width": width, "height": height})
        div = p.locator(".ear-result")
        div.evaluate("e=>e.scrollIntoView({block:'center'})")
        p.screenshot(path=shots / f"ear-{width}.png")
        assert div.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    p.set_viewport_size({"width": 390, "height": 844})
    btn("다른 시작음으로 같은 간격").click()
    delta = first["notes"][1] - first["notes"][0]
    btn(str(abs(delta)) + "반음").click()
    latest = log()["recent"][0]
    assert latest["notes"][0] != first["notes"][0]
    assert latest["notes"][1] - latest["notes"][0] == delta
    expect(p.locator(".ear-result b")).to_have_text("정답")
    saved = log()
    field("음정 화면을 가리고 기억해서 부르기").check()
    btn("듣고 무반주로 재현").click()
    expect(p.locator(".stage-mode")).to_be_visible()
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=18000)
    data = p.evaluate(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result))}"""
    )
    assert len(data) == 1 and data[0]["conditions"]["guide"] == 0
    assert data[0]["conditions"]["aid"] == "청음 · 가림"
    p.reload()
    btn("음형·청음").click()
    assert log() == saved
    assert not errors, errors
    print(
        "Harmonic error, contrast, transposed retry, hidden unaccompanied response and reload OK"
    )
    b.close()
