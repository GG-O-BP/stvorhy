"""Two spoken and sung texts, MusicXML parts and per-student teaching notes."""

import os
import shutil
import tempfile
from pathlib import Path
from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
    shots = Path(os.getenv("STVORHY_SHOTS", tmp))
    p = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844}, service_workers="block"
    )
    p.set_default_timeout(9000)
    errors = []
    outgoing = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "request",
        lambda r: (
            outgoing.append(r.url)
            if r.url.startswith("http") and not r.url.startswith(url)
            else None
        ),
    )

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.locator("dialog").get_by_label(n, exact=True)

    def snap(where, n):
        where.evaluate("e=>e.scrollIntoView({block:'center'})")
        p.wait_for_timeout(160)
        assert p.locator("dialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.screenshot(path=shots / (n + ".png"))

    try:
        p.goto(url)
        btn("오늘").click()
        expand(p, "시범과 확인 문제")
        stage = p.locator(".study-desk")
        for i in range(8):
            field("발성 주제").select_option(index=i)
            if i < 3:
                assert stage.locator("a").get_attribute("rel") == "noreferrer noopener"
            stage.locator(".study-quiz button").nth(i % 2).click()
            expect(stage.locator(".study-quiz")).to_contain_text("맞았습니다.")
        expect(stage).to_contain_text("8 / 8")
        field("발성 주제").select_option(index=0)
        btn("책갈피 추가").click()
        field("나의 관찰").fill("두 번째 음부터 부드럽게")
        snap(stage, "study")
        p.reload()
        btn("오늘").click()
        expand(p, "시범과 확인 문제")
        expect(field("나의 관찰")).to_have_value("두 번째 음부터 부드럽게")
        expect(btn("책갈피 해제")).to_be_visible()
        btn("레슨").click()
        expand(p, "선택 백업과 복원")
        for personal in (False, True):
            if personal:
                field("강사 개인 메모와 나의 관찰 포함").check()
            with p.expect_download() as result:
                btn("선택 백업 저장").click()
            path = Path(tmp) / ("private.stv" if personal else "public.stv")
            result.value.save_as(path)
            assert ("두 번째 음부터 부드럽게".encode() in path.read_bytes()) == personal
            p.locator('input[accept=".stv"]').set_input_files(path)
            expect(p.locator("dialog")).to_contain_text(
                "개인 메모 포함" if personal else "개인 메모 없음"
            )
        p.reload()
        for i, name in enumerate(["Erlkönig", "Il pleure dans mon cœur"]):
            btn("구간·반복").click()
            p.set_viewport_size({"width": 320 if not i else 1100, "height": 844})
            p.locator(".classic-study summary").first.click()
            field("시와 가곡").select_option(index=i)
            btn("낭독 다음 연주 듣기").click()
            p.wait_for_function(
                "document.querySelectorAll('.art-compare audio')[0].currentTime>0.1"
            )
            field("느리게").check()
            assert p.locator(".art-compare audio").first.evaluate(
                "e=>e.playbackRate===.72"
            )
            p.locator(".art-compare audio").first.evaluate(
                "e=>e.currentTime=e.duration-.08"
            )
            p.wait_for_function(
                "document.querySelectorAll('.art-compare audio')[1].currentTime>0.1"
            )
            snap(p.locator(".art-compare"), "art-" + str(i))
            btn("비교 듣기 멈추기").click()
            expect(p.locator(".art-phones button")).to_have_count(6 if i else 9)
            p.locator(".art-phones button").first.click()
            btn("첫 구절과 반주 열기").click()
            expect(p.locator("body")).to_contain_text(name + " · 첫 구절")
            btn("음형·청음").click()
            expand(p, "악보와 시간 가사")
            btn("곡에 저장한 악보 불러오기").click()
            expect(field("악보 제목")).to_have_value(name + " · 첫 구절")
            btn("곡 연습").click()
            p.locator(".classic-study summary").first.click()
            field("시와 가곡").select_option(index=i)
            btn("전체 악보 편집").click()
            expect(field("악보 제목")).to_have_value(name)
            btn("곡 연습").click()
            p.locator(".classic-study summary").first.click()
            field("시와 가곡").select_option(index=i)
            btn("낭독으로 연습").click()
            expect(p.locator("body")).to_contain_text(name + " · 낭독", timeout=25000)
            p.reload()
        assert not outgoing, outgoing
        assert not errors, errors
        print(
            "8 topics, quiz, notes, bookmark, 2 readings, 2 singers, A/B playback, excerpt and full score, no external requests OK"
        )
    except Exception:
        print(errors, p.locator("body").inner_text()[:365])
        raise
    finally:
        browser.close()
