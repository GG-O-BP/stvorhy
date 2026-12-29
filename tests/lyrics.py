"""Timed Hangul over a Japanese solo vocal. Supply a local audio file."""

import os
import re
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

source = Path(sys.argv[1])
expect.set_options(timeout=60000)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
    )
    page = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    loaded = []
    page.context.on(
        "request",
        lambda request: (
            loaded.append(Path(request.url).name)
            if request.url.endswith(("/zipa.onnx", "/romaji.onnx"))
            else None
        ),
    )
    page.add_init_script("""
        window.syllables = new Set()
        const original = CanvasRenderingContext2D.prototype.fillText
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
          if (this.canvas.closest('.plot,.sonogram') && /^[가-힣]+$/.test(text))
            window.syllables.add(text)
          return original.call(this,text,...args)
        }
    """)
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def cues():
        values = []
        while True:
            values.extend(
                page.locator(".cue-list input").evaluate_all(
                    "inputs => inputs.map(el => el.value)"
                )
            )
            if button("다음").is_disabled():
                return values
            button("다음").click()

    def load(mode):
        button("곡 불러오기").click()
        page.locator("#import-method").select_option(mode)
        page.locator("dialog input[type=file]").first.set_input_files(source)
        if mode == "solo":
            page.get_by_label("가이드에 한글 발음 표시").check()
            expect(button("일본어")).to_have_attribute("aria-pressed", "true")
        else:
            expect(page.get_by_text("가이드에 한글 발음 표시")).to_have_count(0)
        button("불러오기").click()
        expect(page.locator(".overlay")).to_have_count(0, timeout=300000)

    load("solo")
    assert loaded == ["zipa.onnx", "romaji.onnx"], loaded
    phrase = page.locator(".phrase")
    expect(phrase).to_have_text(re.compile("^[가-힣]+$"))
    first = phrase.text_content()[0]
    button("발음").click()
    expect(phrase).to_have_count(0)
    button("발음").click()
    button("가이드").click()
    expect(phrase).to_have_count(0)
    button("가이드").click()
    button("발음 편집").click()
    t = page.get_by_label("1번 시작 시간(초)", exact=True)
    text = page.get_by_label("1번 발음", exact=True)
    expect(text).to_have_value(first)
    start = float(t.input_value())
    time = max(0, min(start - 0.03, 1.5))
    t.fill(f"{time:.2f}")
    text.fill("연습")
    button("발음 적용").click()
    expect(phrase).to_contain_text("연습")
    page.wait_for_function("syllables.has('연습')")
    for width in [320, 390, 1280]:
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth"
        )
    page.get_by_title("속도와 키").click()
    page.locator("dialog input").first.fill("0.75")
    button("적용하기").click()
    expect(page.locator(".overlay")).to_have_count(0)
    button("발음 편집").click()
    assert abs(float(t.input_value()) - time / 0.75) < 0.012
    page.get_by_title("닫기").click()
    page.evaluate("syllables.clear()")
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    expect(page.locator(".waveform").first).to_be_visible()
    expect(phrase).to_have_count(0)
    assert not page.evaluate("syllables.has('연습')")
    page.get_by_role("tab", name="통합", exact=True).click()
    page.wait_for_function("syllables.has('연습')")
    page.get_by_role("tab", name="피치-볼륨", exact=True).click()
    # Reopen the song before recording. Check all pages of recognition
    # results including edited syllables and the adjusted playback times.
    button("발음 편집").click()
    before = cues()
    assert len(before) > 2 and "연습" in before
    page.reload()
    button("곡 보관함").click()
    button("열기").click()
    expect(phrase).to_contain_text("연습")
    button("발음 편집").click()
    expect(button("일본어")).to_have_attribute("aria-pressed", "true")
    assert cues() == before
    page.get_by_title("닫기").click()
    expect(button("일본어 가창 트레이너 열기")).to_be_visible()
    load("student")
    expect(phrase).to_contain_text("연습")
    page.locator(".summary button").click()
    page.locator("dialog textarea").fill("발음 연습")
    button("저장").click()
    expect(page.locator("dialog")).to_contain_text("레슨 기록에 저장했습니다.")
    page.reload()
    button("레슨 기록").click()
    button("열기").click()
    expect(phrase).to_contain_text("연습")
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    expect(page.locator(".evidence").first).to_contain_text("분리 없이 · SwiftF0")
    page.get_by_role("tab", name="피치-볼륨", exact=True).click()
    # A failed replacement must keep the edited cues and audio usable.
    for model, label in [("romaji", "RomajiASR"), ("zipa", "ZIPA")]:
        if model == "zipa":
            page.unroute("**/models/romaji.onnx")
        page.route("**/models/" + model + ".onnx", lambda route: route.abort())
        button("발음 편집").click()
        button("다시 분석").click()
        button("기존 발음을 교체하고 분석").click()
        expect(page.locator(".toast")).to_contain_text(label + " 한글 발음 분석에 실패")
        expect(phrase).to_contain_text("연습")
    load("solo")
    expect(page.locator(".now strong")).to_have_text(source.stem)
    expect(button("한글 발음 추가")).to_be_visible()
    button("한글 발음 추가").click()
    page.locator("dialog button").filter(has_text="에 추가").click()
    text.fill("시작")
    button("발음 적용").click()
    expect(phrase).to_contain_text("시작")
    assert not errors, errors
    print(
        "Hangul recognition, canvas labels, edits, tempo, library, history and fallback OK"
    )
    browser.close()
