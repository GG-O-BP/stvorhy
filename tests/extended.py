"""Studio score editor, multi-voice, packaged examples and variable-time accompaniment."""

import os
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = Path(os.getenv("STVORHY_SHOTS", ".dev/evidence/shots"))
shots.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = browser.new_page(
        locale="ko-KR",
        viewport={"width": 1380, "height": 910},
        permissions=["microphone"],
        service_workers="block",
    )
    p.set_default_timeout(7000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "request",
        lambda r: (
            errors.append(r.url)
            if r.url.startswith("http") and not r.url.startswith(url)
            else None
        ),
    )
    p.goto(url)

    def b(label):
        return p.get_by_role("button", name=label, exact=True)

    def click(label):
        b(label).click()

    def field(label):
        return p.locator("dialog").get_by_label(label, exact=True)

    def shot(name):
        p.wait_for_timeout(250)
        p.screenshot(path=shots / (name + ".png"))
        assert p.evaluate(
            "[...document.querySelectorAll('dialog .dialog-body,body')].every(x=>x.scrollWidth<=x.clientWidth+2)"
        )

    def dl(label, ext):
        with p.expect_download() as info:
            click(label)
        f = Path(tmp) / ("sample." + ext)
        info.value.save_as(f)
        return f

    def load(f):
        p.locator('dialog input[accept*=".midi"]').set_input_files(f)

    def close():
        p.get_by_title("닫기", exact=True).click()

    try:
        click("트레이닝")
        click("합성 예시 열기")
        p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
        p.get_by_text("구간 스펙트럼 · 배음 추적과 필터 청취", exact=True).click()
        click("배음 궤적")
        click("H2 따라가기")
        click("예시 필터 듣기")
        expect(b("필터 정지")).to_be_visible()
        click("필터 정지")
        click("장기 평균 스펙트럼")
        p.locator(".region-chart").evaluate('el=>el.scrollIntoView({block:"center"})')
        shot("spectrum")
        assert dl("분석 CSV", "csv").stat().st_size > 4000
        assert dl("예시 필터 WAV", "wav").stat().st_size > 4000
        p.get_by_role("tab", name="피치-볼륨", exact=True).click()
        click("구간·반복")
        fixture = browser.new_page()
        fixture.set_content(
            "<main style='break-after:page'>Music sheet, locally generated blank exercise.</main><h2>Second page</h2>"
        )
        pdf = Path(tmp) / "page.pdf"
        fixture.pdf(path=str(pdf))
        fixture.close()
        expand(p, "악보와 시간 가사")
        load(pdf)
        click("악보 보기")
        p.wait_for_function("document.querySelector('canvas.pdf-paper')?.width>310")
        click("필기")
        mark = p.locator("svg[aria-label='악보 필기']")
        mark.evaluate("x=>x.scrollIntoView({block:'center'})")
        r = mark.bounding_box()
        x, y = r["x"] + r["width"] * 0.47, r["y"] + r["height"] * 0.46
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + 58, y + 28, steps=7)
        p.mouse.up()
        expect(mark.locator("polyline")).to_have_count(1)
        click("버튼 배치")
        field("악보 버튼 이름").fill("출발음")
        mark.click(position={"x": 135, "y": 180})
        click("출발음")
        click("버튼 배치")
        field("악보 버튼 동작").select_option("책갈피")
        field("악보 버튼 이름").fill("둘째 쪽")
        field("이동할 쪽").fill("2")
        p.keyboard.press("Tab")
        mark.click(position={"x": 245, "y": 220})
        click("둘째 쪽")
        expect(p.locator("canvas.pdf-paper")).to_have_attribute(
            "aria-label", "악보 2쪽"
        )
        expect(mark.locator("polyline")).to_have_count(0)
        close()
        click("구간·반복")
        click("악보 보기")
        expect(mark.locator("polyline")).to_have_count(1)
        p.wait_for_function("document.querySelector('canvas.pdf-paper')?.width>310")
        click("출발음")
        shot("paper")
        click("빈 악보에서 시작")
        expect(p.locator(".score-paper svg").first).to_be_visible()
        click("성부 복제")
        click("성부 ♭")
        click("다음 음")
        field("음절").fill("꿈")
        field("이 음부터 BPM").fill("75")
        p.keyboard.press("Tab")
        click("되돌리기")
        click("다시 적용")
        p.locator(".score-paper").evaluate('el=>el.scrollIntoView({block:"center"})')
        shot("score")
        xml = dl("MusicXML 저장", "musicxml")
        midi = dl("MIDI 저장", "mid")
        assert "꿈" in xml.read_text()
        assert midi.read_bytes()[:4] == b"MThd"
        load(midi)
        expect(field("악보 제목")).to_have_value("sample.mid")
        expect(field("내 성부").locator("option")).to_have_count(2)
        load(xml)
        expect(field("악보 제목")).to_have_value("sample.musicxml")
        expect(field("내 성부").locator("option")).to_have_count(2)
        p.set_viewport_size({"width": 390, "height": 844})
        p.locator(".score-paper").evaluate('el=>el.scrollIntoView({block:"center"})')
        shot("mobile-score")
        click("내 성부 빼기")
        if os.getenv("STVORHY_TRAINING_ONLY") != "1":
            click("구간·반복")
            expand(p, "가창 추종 반주")
            click("이 구간 추종 녹음")
            expect(p.locator(".run-status")).to_be_visible()
            p.wait_for_timeout(900)
            shot("mobile-follow")
            expect(p.locator(".coach-tabs")).to_be_visible(timeout=16000)
            expect(p.locator("dialog")).to_contain_text("추종")
            shot("mobile-follow-result")
            click("↩ 연습하던 곡에 적용하기")
        p.set_viewport_size({"width": 1380, "height": 910})
        click("구간·반복")
        field("녹음 횟수").fill("2")
        field("사이 휴식 (초)").fill("0")
        p.keyboard.press("Tab")
        click("연속 녹음 시작")
        expect(p.locator(".coach-tabs")).to_be_visible(timeout=22000)
        click("곡 연습")
        expand(p, "성부별 리허설")
        click("분리 성부 추가")
        field("성부 녹음").select_option(index=1)
        click("분리 성부 추가")
        p.locator(".double-review summary").click()
        click("좌우로 듣기")
        expect(p.locator(".double-wave")).to_have_count(2)
        click("듣기 중지")
        expect(p.locator(".voice-stem")).to_have_count(2)
        p.locator(".voice-stem").first.evaluate(
            'el=>el.scrollIntoView({block:"center"})'
        )
        shot("ensemble")
        wav = dl("합창 WAV 저장", "wav")
        assert wav.stat().st_size > 1000
        click("훈련")
        expand(p, "리듬 모사와 즉흥")
        click("재즈")
        p.locator(".beats button").first.click()
        p.locator(".beats").evaluate('el=>el.scrollIntoView({block:"center"})')
        shot("groove")
        expand(p, "전문 가수 시범실")
        click("B　메사 디 보체")
        expect(p.locator("dialog audio")).to_have_attribute(
            "src", "/vocalset/f1_long_messa_a.wav"
        )
        expect(b("일시정지")).to_be_visible()
        p.locator(".demo-transport").evaluate('el=>el.scrollIntoView({block:"center"})')
        p.wait_for_function("document.querySelector('dialog audio').currentTime>0.02")
        click("도움 된 시범으로 기억")
        shot("vocalset")
        click("선택한 시범 그래프 열기")
        expect(p.locator("body")).to_contain_text("메사 디 보체", timeout=45000)
        expect(p.locator("dialog")).to_be_hidden()
        if b("일시정지").is_visible():
            click("일시정지")
        p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
        p.get_by_text("모음 궤적 · F1과 F2", exact=True).click()
        expect(b("포먼트 CSV")).to_be_visible(timeout=25000)
        p.locator(".vowel-map").evaluate('el=>el.scrollIntoView({block:"center"})')
        shot("vowels")
        table = dl("포먼트 CSV", "csv")
        assert len(table.read_text().splitlines()) > 8
        assert not errors, errors
        print("Extended rehearsal OK")
    except Exception:
        p.screenshot(path=shots / "failure.png")
        print(errors, p.locator("body").inner_text()[-750:])
        raise
    finally:
        browser.close()
