"""The short loop must save once, whether the singer stops or reaches the end."""

import os
import shutil

from playwright.sync_api import expect, sync_playwright


def exercise(browser, width, height):
    page = browser.new_page(
        locale="ko-KR",
        permissions=["microphone"],
        viewport={"width": width, "height": height},
        service_workers="block",
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(16000)
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def button(name):
        return (
            page.get_by_role("button", name=name, exact=True)
            .or_(page.get_by_title(name, exact=True))
            .filter(visible=True)
            .first
        )

    button("트레이닝").click()
    button("롱톤").click()
    button("연습 시작").click()
    button("일시 정지").click()
    button("구간 반복").click()
    page.get_by_role("spinbutton").first.fill("0.25")
    page.get_by_role("spinbutton").last.fill("4.75")
    button("반복 재생").click()
    button("일시 정지").click()
    for number in (1, 2):
        page.get_by_role("slider", name="재생 위치", exact=True).press("Home")
        button("녹음 시작").click()
        stop = button("녹음 중지")
        stop.wait_for()
        if number == 1:
            page.wait_for_timeout(450)
            stop.click()
        stop.wait_for(state="hidden")
        expect(page.get_by_text("레슨 기록에 저장했습니다.", exact=True)).to_be_visible(
            timeout=16000
        )
        button("레슨 기록").click()
        expect(page.locator("dialog .record")).to_have_count(number)
        button("닫기").click()
    page.reload()
    button("레슨 기록").click()
    expect(page.locator("dialog .record")).to_have_count(2)
    assert not errors, errors
    print(
        width,
        "manual stop, auto stop and exactly two saved takes after restart OK",
        flush=True,
    )
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    for viewport in [(1380, 910), (390, 844)]:
        exercise(browser, *viewport)
    browser.close()
