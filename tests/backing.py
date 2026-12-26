"""Local guide / accompaniment sync, preview, commit and library round trip."""

import io
import math
import os
import shutil
import struct
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

SR = 44100


def phrase(path, bed):
    notes = [60, 64, 62, 65, 69, 62, 67, 65, 64, 60, 67, 69, 65, 62, 69, 72, 67, 64, 62, 65, 67, 60, 64, 67]
    with wave.open(str(path), "wb") as f:
        f.setparams((1, 2, SR, 0, "NONE", "PCM"))
        f.writeframes(bytes(2 * round(SR * (.6 if bed else .2))))
        for i, note in enumerate(notes):
            count = round(SR * (.31 + (i * 7 % 5) * .06) * (1.06 if bed else 1))
            omega = math.tau * 440 * 2 ** ((note - 69 + (2.2 - 12 if bed else 0)) / 12) / SR
            data = bytearray(2 * count)
            for j in range(count):
                x, v = omega * j, j / count
                harmony = (.55 * math.sin(1.4983 * x) + .33 * math.sin(2 * x) if bed
                           else .32 * math.sin(2 * x) + .15 * math.sin(3 * x))
                amp = 10200 * min(1, v * 30, max(0, (.91 - v) * 30))
                struct.pack_into("<h", data, j * 2, int((math.sin(x) + harmony) * amp))
            f.writeframes(data)


def button(name):
    return p.get_by_role("button", name=name, exact=True)


def open_mixer():
    p.get_by_title("트랙 믹서", exact=True).click()
    expect(p.locator(".bed-editor")).to_be_visible()


def finish():
    button("완료").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=90000)
    expect(p.locator("dialog")).not_to_be_visible()


def audio(tracks=("가이드 보컬", "반주")):
    p.get_by_title("내보내기", exact=True).click()
    files = []
    for track in tracks:
        with p.expect_download() as download:
            p.locator("dialog button.list-row").filter(has_text=track).last.click()
        files.append(download.value.path().read_bytes())
    p.get_by_title("닫기", exact=True).click()
    return files


def size(data):
    with wave.open(io.BytesIO(data)) as f:
        return f.getnframes()


def check():
    return p.locator(".bed-adjust output").all_text_contents()


def drag(pixels):
    r = p.locator(".bed-drag")
    r.scroll_into_view_if_needed()
    rect = r.bounding_box()
    x, y = rect["x"] + rect["width"] / 2, rect["y"] + 10
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x + pixels, y, steps=4)
    p.mouse.up()


with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    guide, bed = folder / "노래.wav", folder / "피아노.wav"
    phrase(guide, False)
    phrase(bed, True)
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    p = browser.new_page(locale="ko-KR", viewport={"width":390,"height":844},
                         has_touch=True, is_mobile=True, service_workers="block")
    url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
    errors = []
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.on("request", lambda r: errors.append(r.url) if r.url.startswith("http") and not r.url.startswith(url) else None)
    p.goto(url)
    button("곡 불러오기").click()
    p.locator("#import-method").select_option("solo")
    p.locator("dialog input[type=file]").first.set_input_files(guide)
    p.get_by_text("별도 반주 파일 사용").click()
    p.locator("dialog input[type=file]").last.set_input_files(bed)
    button("불러오기").click()
    expect(p.locator(".now strong")).to_have_text("노래", timeout=120000)
    initial = audio()
    offset = p.get_by_role("spinbutton", name="반주 시작 보정 · 초")
    open_mixer()
    levels = p.locator(".track-level input")
    initial_levels = levels.evaluate_all("els => els.map(e => e.value)")
    for label in ("가이드만 듣기", "함께 듣기"):
        button(label).click()
        expect(p.locator(".bed-cursor")).to_be_visible()
        button("중지").click()
        expect(p.locator(".bed-cursor")).not_to_be_visible()
        assert levels.evaluate_all("els => els.map(e => e.value)") == initial_levels
    button("반주 100ms 앞당기기").click()
    button("반주 10ms 늦추기").click()
    expect(offset).to_have_value("-0.09")
    drag(20)
    assert float(offset.input_value()) > .1
    button("여기 고정").click()
    p.get_by_role("slider", name="함께 들을 위치").fill("8")
    drag(12)
    assert check()[0] != "100%"
    button("되돌리기").click()
    expect(offset).to_have_value("0")
    button("가이드에 자동 맞춤").click()
    expect(p.locator(".bed-status")).to_contain_text("구간 일치", timeout=30000)
    before = check()
    assert abs(float(before[0].rstrip("%")) - 106) < .35 and before[1:] == ["-2반음", "-20ct"], before
    start = float(offset.input_value())
    assert abs(start - (.2 - .6/1.06)) < .025, start
    for name in ("보정 전", "보정 후"):
        button(name).click()
        expect(p.locator(".bed-cursor")).to_be_visible(timeout=30000)
        button("중지").click()
        expect(p.locator(".bed-cursor")).not_to_be_visible()
    p.keyboard.press("Escape")
    assert audio() == initial
    open_mixer()
    button("가이드에 자동 맞춤").click()
    expect(p.locator(".bed-status")).to_contain_text("구간 일치", timeout=30000)
    finish()
    adjusted = audio()
    assert adjusted[0] == initial[0] and adjusted[1] != initial[1]
    assert abs(size(initial[1])/size(adjusted[1]) - 1.06) < .0035
    p.reload()
    button("곡 보관함").click()
    button("열기").click()
    expect(p.locator(".now strong")).to_have_text("노래", timeout=30000)
    assert audio() == adjusted
    open_mixer()
    assert check() == before and float(offset.input_value()) == start
    finish()
    p.get_by_title("속도와 키").click()
    p.locator("dialog input").first.fill("0.75")
    button("적용하기").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=90000)
    scaled = audio()
    for a,b in zip(adjusted,scaled):
        assert abs(size(a)/size(b)-.75) < .0001
    open_mixer()
    assert abs(float(offset.input_value())-start/.75) < .002
    assert check() == before
    button("초기화").click()
    finish()
    assert audio()[0] == scaled[0]
    p.get_by_title("속도와 키").click()
    button("초기화").click()
    button("적용하기").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=90000)
    assert audio() == initial
    # A backing-only edit must preserve the student take and the current cue.
    button("곡 불러오기").click()
    p.locator("#import-method").select_option("student")
    p.locator("dialog input[type=file]").first.set_input_files(guide)
    button("불러오기").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=90000)
    voice = audio(("내 보컬",))
    timeline = p.locator(".timeline input")
    timeline.fill("2")
    open_mixer()
    p.get_by_role("slider", name="미세 음정", exact=True).fill("22")
    p.get_by_role("slider", name="속도", exact=True).fill("97")
    button("반주 10ms 늦추기").click()
    finish()
    expect(timeline).to_have_value("2")
    assert audio(("내 보컬",)) == voice
    assert audio()[0] == initial[0]
    # Replacing the file drops all file-specific corrections.
    button("곡 불러오기").click()
    p.locator("#import-method").select_option("bed")
    p.locator("dialog input[type=file]").first.set_input_files(guide)
    button("불러오기").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=90000)
    open_mixer()
    assert check() == ["100%", "0반음", "0ct"]
    expect(offset).to_have_value("0")
    finish()
    assert not errors, errors
    print("Sync, two points, A/B, cancellation, render, reload, practice tempo and exact reset OK", start, before)
    browser.close()
