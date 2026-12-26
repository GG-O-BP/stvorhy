"""Exercise timing, metadata, suggested repertoire and Praat TextGrid in the built studio."""

import math
import os
import shutil
import struct
import tempfile
import wave
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    shots = Path(os.getenv("STVORHY_SHOTS", td))
    p = b.new_page(locale="ko-KR", viewport={"width": 390, "height": 844}, service_workers="block")
    p.set_default_timeout(10000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.get_by_label(n, exact=True)

    def summary(n):
        p.locator("summary").filter(has_text=n).click()

    def grid():
        btn("테이크 복습").click()
        summary("TextGrid ·")

    btn("트레이닝").click()
    btn("합성 예시 열기").click()
    grid()
    field("주석 층").select_option(index=4)
    field("표지 내용").fill('같이 듣기 "아"')
    field("표지 시각").fill("0.623")
    p.keyboard.press("Tab")
    btn("표지 저장").click()
    summary("층 추가와 파일")
    f = Path(td) / "notes.TextGrid"
    f.write_text(
        'File type = "ooTextFile"\nObject class = "TextGrid"\n\n0\n3\n<exists>\n2\n"IntervalTier"\n"독일어"\n0\n3\n2\n0\n1\n"groß"\n1\n3\n"ruhig"\n"TextTier"\n"박자"\n0\n3\n1\n0.125\n"한 번"\n',
        encoding="utf-16",
    )
    p.locator('input[accept*=".TextGrid"]').set_input_files(f)
    expect(p.locator(".grid-layers>div")).to_have_count(7)
    btn("닫기").click()
    grid()
    field("주석 층").select_option(index=5)
    field("표지").select_option(value="1")
    btn("이 표지 확대").click()
    expect(field("검토 시작 (초)")).to_have_value("1")
    p.locator(".grid-trace").evaluate("el=>el.scrollIntoView({block:'start'})")
    p.wait_for_timeout(300)
    p.screenshot(path=shots / "annotation.png")
    summary("층 추가와 파일")
    with p.expect_download() as dl:
        btn("TextGrid 내보내기").click()
    path = shots / "review.TextGrid"
    dl.value.save_as(path)
    out = path.read_text()
    assert '같이 듣기 ""아""' in out and "groß" in out and "한 번" in out
    print("Imported layers, zoom, persisted preview and exported", path, flush=True)
    btn("닫기").click()
    audio = Path(td) / "intervals.wav"
    with wave.open(str(audio), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        f.writeframes(
            b"".join(
                struct.pack(
                    "<h",
                    round(
                        8200
                        * math.sin(
                            2
                            * math.pi
                            * [440, 659.25, 440, 440][i // 44100]
                            * i
                            / 44100
                        )
                    ),
                )
                for i in range(44100 * 4)
            )
        )
    btn("곡 불러오기").click()
    p.locator("input[type=file]").first.set_input_files(audio)
    p.locator("#import-method").select_option("solo")
    btn("불러오기").click()
    expect(p.locator(".now strong")).to_have_text("intervals", timeout=80000)
    btn("음형·청음").click()
    p.locator(".coach-tabs").get_by_text("오늘", exact=True).click()
    expand(p, "내 음역과 곡의 키")
    btn("직접 범위 지정").click()
    btn("내 음역으로 선곡하기").click()
    btn("가이드 전체 미리 듣기").click()
    p.wait_for_function("document.querySelector('.saved-song audio')?.duration>3.96")
    btn("미리 듣기 닫기").click()
    btn("이름 변경").click()
    summary("레퍼토리 정보")
    field("작곡가").fill("연습곡 작곡가")
    field("배역").fill("주역")
    btn("이름 저장").click()
    expect(p.locator("article.saved-song")).to_contain_text("주역")
    field("곡 이름 검색").fill("연습곡 작곡가")
    p.get_by_label("내 음역으로 선곡").select_option(label="도약")
    btn("음역과 구절로 추천").click()
    expect(btn("추천 구절 열기")).to_be_visible()
    picker = p.get_by_label("추천 구절 선택", exact=False)
    expect(picker.locator("option")).to_have_count(2)
    picker.select_option(index=1)
    expect(p.locator(".passage-choices")).to_contain_text("7반음 하행")
    btn("저장된 키로 구절 듣기").click()
    p.wait_for_function(
        "document.querySelector('.passage-choices audio')?.duration < 3.8"
    )
    expect(p.locator(".now strong")).to_have_text("intervals")
    p.screenshot(path=shots / "repertoire.png")
    picker.select_option(index=0)
    expect(p.locator(".passage-choices audio")).to_have_count(0)
    btn("추천 구절 열기").click()
    expect(p.locator("dialog")).to_be_hidden()
    expect(p.locator(".loading")).to_have_count(0, timeout=60000)
    btn("곡 보관함").click()
    expect(p.locator("article.saved-song")).to_contain_text("주역")
    print(p.locator("article.saved-song").inner_text(), flush=True)
    assert not errors, errors
    b.close()
