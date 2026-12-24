"""Browser WebRTC under a kernel delay and outage. Run with keyboard_network.sh."""

import os
import re
import shutil
import subprocess
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

if os.readlink("/proc/self/ns/net") == os.environ["STVORHY_OUTER_NET"]:
    raise SystemExit("Requires an isolated network")
peer = os.environ["STVORHY_PEER_PID"]
if os.readlink(f"/proc/{int(peer)}/ns/net") == os.readlink("/proc/self/ns/net"):
    raise SystemExit("Second isolated network missing")
remote = os.environ["STVORHY_REMOTE_BROWSER"]
os.environ["STVORHY_CHROME"] = shutil.which("chromium") or shutil.which("google-chrome")
errors = []


def button(p, label):
    return p.get_by_role("button", name=label, exact=True)


def field(p, label):
    return p.locator("dialog").get_by_label(label, exact=True)


def delay(*args):
    subprocess.run(
        ["tc", "qdisc", "change", "dev", "lesson-a", "root", "netem", *args], check=True
    )


with sync_playwright() as play:

    def launch(exe):
        browser = play.chromium.launch(
            executable_path=exe,
            args=[
                "--use-fake-device-for-media-stream",
                "--mute-audio",
                "--disable-background-networking",
            ],
        )
        p = browser.new_page(
            locale="ko-KR",
            service_workers="block", viewport={"width": 390, "height": 840}
        )
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.set_default_timeout(22500)
        p.goto("http://127.0.0.1:1421")
        button(p, "음형·청음").click()
        expand(p, "건반으로 음형 만들기")
        p.locator(".concert summary").click()
        field(p, "88건반").select_option(label="자유 연주")
        return browser, p

    b, a = launch(shutil.which("google-chrome") or shutil.which("chromium"))
    c, z = launch(remote)

    def pair():
        button(a, "초대 코드 만들기").click()
        for p, r in [(a, z), (z, a)]:
            field(r, "상대 건반 코드").fill(field(p, "내 건반 코드").input_value())
            button(r, "코드 연결").click()
        for p in (a, z):
            status = p.locator(".key-link")
            expect(status).to_contain_text("왕복", timeout=19000)
            value = int(re.search(r"(\d+) ms", status.inner_text())[1])
            assert 78 <= value < 1501, value
            print("Minimum measured RTT", value, "ms")

    pair()
    button(a, "현재 음형 보내기").click()
    expect(z.locator(".received-score")).to_contain_text("BPM")
    expect(a.locator(".share-score")).to_contain_text("상대 기기에 도착")
    button(z, "교대 연습 제안").click()
    button(a, "수락하고 함께 시작").click()
    for p in (a, z):
        expect(p.locator(".cue-stage")).to_contain_text("시범 듣기", timeout=10000)
    button(z, "양쪽 재생 중지").click()
    expect(a.locator(".cue-stage")).to_contain_text("수업 연습 중지")
    out = os.getenv("STVORHY_SHOTS")
    if out:
        z.locator(".received-score").evaluate('e=>e.scrollIntoView({block:"center"})')
        z.screenshot(path=Path(out) / "network.png")
    button(a, "C4 위치").click()
    note = button(a, "E4 건반")
    note.scroll_into_view_if_needed()
    note.hover()
    a.mouse.down()
    key = z.locator('.grand [data-note="64"]')
    expect(key).to_have_attribute("data-playing", "true")
    delay("loss", "100%")
    a.mouse.up()
    expect(z.locator(".key-link")).to_contain_text("확인 중", timeout=7500)
    expect(key).to_have_attribute("data-playing", "false")
    delay("delay", "45ms", "4ms")
    for p in (z, a):
        expect(p.locator(".key-link")).to_contain_text("왕복", timeout=8000)
    button(a, "시범 듣기 전달").click()
    expect(z.locator(".live-cues strong")).to_contain_text("상대 · 시범 듣기")
    print("Actual UDP interruption, release and recovery OK")
    button(a, "건반 연결 해제").click()
    expect(z.locator(".key-link")).to_contain_text("종료")
    pair()
    button(z, "교재로 저장").click()
    expect(button(z, "교재에 저장됨")).to_be_disabled()
    print("Reconnected and saved received exercise OK")
    assert not errors, errors
    b.close()
    c.close()
