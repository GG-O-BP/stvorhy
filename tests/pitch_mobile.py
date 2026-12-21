"""Mobile pitch gestures, independent bands and live recording in a new browser profile."""

import os
import shutil
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from views import URL


def run(browser, shots):
    page = browser.new_page(
        viewport={"width": 390, "height": 844},
        device_scale_factor=1,
        locale="ko-KR",
        has_touch=True,
        is_mobile=True,
        service_workers="block",
        permissions=["microphone"],
    )
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)

    def title(label):
        return page.get_by_title(label, exact=True)

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    controls = page.locator(".range-panel")
    chart = page.locator(".plot canvas")
    timeline = page.locator(".timeline input")
    scale = page.locator(".pitch-range")
    delta = page.get_by_role("slider", name="음정 편차 높이")
    volume = page.get_by_role("slider", name="볼륨 그래프 높이")
    touch = page.context.new_cdp_session(page)

    def pinch():
        box = chart.bounding_box()
        x = round(box["x"] + box["width"] * 0.52)
        y = round(box["y"] + box["height"] * 0.4)
        for n, gap in enumerate([35, 45, 54, 65]):
            touch.send("Input.dispatchTouchEvent", {
                "type": "touchMove" if n else "touchStart",
                "touchPoints": [{"x": x, "y": y - gap, "id": 1}, {"x": x, "y": y + gap, "id": 2}],
            })
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        expect(scale).to_have_attribute("data-manual", "true")

    def drag(locator, x, y, dx, dy):
        loc = locator.bounding_box()
        left, top = loc["x"] + x, loc["y"] + y
        page.mouse.move(left, top)
        page.mouse.down()
        page.mouse.move(left + dx, top + dy, steps=8)
        page.mouse.up()

    button("트레이닝").click()
    button("합성 예시 열기").click()
    expect(page.locator(".now")).to_contain_text("합성 가이드와 보컬")
    page.evaluate("document.fonts.ready")
    timeline.fill("2.38")
    expect(volume).to_have_count(0)
    expect(delta).to_be_visible()
    for w, h, minimum in [(320, 640, 95), (360, 740, 175), (844, 390, 90), (390, 844, 200)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(180)
        box = chart.bounding_box()
        assert box["y"] + box["height"] <= page.locator("footer").bounding_box()["y"] + 1, box
        handle = delta.bounding_box()
        # Handle is centered on the separator. The fixture has a guide and no lyrics.
        top = 5 if box["height"] < 170 else 11
        melody = handle["y"] + handle["height"] / 2 - box["y"] - top
        assert melody >= minimum, (w, h, box, melody)
        print(w, h, "melody height", round(melody, 1))
        expect(title("꽉 찬 화면")).to_be_in_viewport()
        page.screenshot(path=shots / f"pitch-{w}.png")

    button("예시 분석").tap()
    expect(page.locator(".summary")).to_contain_text("평균 편차")
    expect(page.locator(".summary div").first).to_be_visible()
    button("예시 분석").tap()
    expect(page.locator(".summary div").first).to_be_hidden()

    pinch()
    after = scale.inner_text()
    drag(chart, 124, 135, 3, 55)
    assert scale.inner_text() != after
    expect(timeline).to_have_value("2.38")
    expect(page.locator(".loopbar")).to_have_count(0)
    scale.tap()
    button("2옥타브").tap()
    expect(button("2옥타브")).to_have_attribute("aria-pressed", "true")
    button("1옥타브").tap()
    title("음역 올리기").tap()
    button("볼륨 그래프").tap()
    expect(volume).to_be_visible()
    button("음정 편차").tap()
    expect(delta).to_have_count(0)
    button("음정 편차").tap()
    page.screenshot(path=shots / "range.png")
    page.keyboard.press("Escape")
    expect(controls).to_have_count(0)

    start = int(delta.get_attribute("aria-valuenow"))
    drag(delta, 18, 12, 0, -26)
    assert int(delta.get_attribute("aria-valuenow")) > start + 20
    start = int(volume.get_attribute("aria-valuenow"))
    volume.press("ArrowUp")
    assert int(volume.get_attribute("aria-valuenow")) > start + 4
    expect(timeline).to_have_value("2.38")
    page.screenshot(path=shots / "bands.png")
    scale.tap()
    button("초기화").tap()
    page.keyboard.press("Escape")
    expect(volume).to_have_count(0)
    expect(scale).to_have_attribute("data-manual", "false")

    drag(chart, 86, 140, 180, 3)
    loop = page.locator(".loopbar")
    expect(loop).to_be_visible()
    selection = loop.inner_text()
    pinch()
    assert loop.inner_text() == selection
    title("꽉 찬 화면").tap()
    expect(page.locator(".focused .readings")).to_be_visible()
    expect(scale).to_have_attribute("data-manual", "true")
    title("반복 해제").tap()
    expect(title("구간 반복")).to_be_enabled()
    page.screenshot(path=shots / "full.png")
    page.reload()
    title("꽉 찬 화면 닫기").tap()
    expect(button("트레이닝")).to_be_visible()
    page.reload()
    expect(button("트레이닝")).to_be_visible()
    expect(page.locator(".studio.focused")).to_have_count(0)

    title("녹음 시작").tap()
    expect(title("녹음 중지")).to_be_in_viewport()
    before = float(timeline.input_value())
    pinch()
    title("꽉 찬 화면").tap()
    page.wait_for_timeout(500)
    assert float(timeline.input_value()) > before
    expect(title("녹음 중지")).to_be_in_viewport()
    page.screenshot(path=shots / "live.png")
    title("녹음 중지").tap()
    expect(page.locator(".toast")).to_contain_text("저장했습니다")
    title("꽉 찬 화면 닫기").tap()
    button("레슨 기록").tap()
    expect(page.locator("article.record")).to_have_count(1)
    assert not errors, errors
    print("Mobile range, bands, loop, focus, recording and recall OK")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        shots = Path(os.getenv("STVORHY_SHOTS", tmp))
        shots.mkdir(exist_ok=True, parents=True)
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--use-fake-device-for-media-stream", "--mute-audio"],
        )
        run(browser, shots)
        browser.close()
