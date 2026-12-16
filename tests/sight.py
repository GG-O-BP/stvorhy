import os
import shutil
import tempfile
from pathlib import Path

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

    btn("건반").click()
    expect(p.locator(".keyboard-monitor")).to_be_visible()
    btn("그래프").click()
    open_sight()
    for label, x in [
        ("시창 박자표", "6/8"),
        ("시창 성부", "테너"),
        ("시창 조표", "Bb"),
        ("시창 난도", "3도와 쉼표"),
    ]:
        field(label).select_option(label=x)
    num("시창 BPM", 168)
    num("문제 번호", 19)
    btn("같은 난도로 새 문제").click()
    expect(field("문제 번호")).to_have_value("20")
    btn("시창 연습 열기").click()
    expect(p.locator(".live-reading svg").first).to_be_visible()
    p.screenshot(path=shots / "sight-open.png")
    btn("재생").click()
    p.wait_for_function("document.querySelector('.live-reading')?.dataset.note>1")
    btn("일시 정지").click()
    open_sight()
    expect(field("문제 번호")).to_have_value("20")
    btn("초견 녹음 시작").click()
    expect(p.locator(".stage-mode .live-reading svg").first).to_be_visible()
    p.wait_for_function(
        "document.querySelector('.stage-mode .live-reading')?.dataset.note>1"
    )
    p.screenshot(path=shots / "sight.png")
    expect(p.locator(".stage-mode .live-reading")).to_contain_text("6/8")
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=13000)
    items = p.evaluate(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result))}"""
    )
    assert len(items) == 1 and items[0]["conditions"]["guide"] == 0, items
    assert items[0]["conditions"]["aid"] == "시창 · 악보 미리 보기"
    btn("닫기").click()
    open_sight()
    btn("다른 악보로 바로 시창").click()
    expect(p.locator(".stage-mode .live-reading svg").first).to_be_visible()
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=15000)
    played = p.evaluate(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result.sort((a,b)=>a.created-b.created)))}"""
    )
    assert len(played) == 2 and played[-1]["source"] != played[0]["source"]
    assert (
        played[-1]["conditions"]["aid"] == "시창 · 새 악보"
        and played[-1]["conditions"]["guide"] == 0
    )
    assert not errors, errors
    print(items[0]["title"], items[0]["conditions"]["range"], flush=True)
    b.close()
