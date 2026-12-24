"""Use a standalone guide to start a new web session with the network offline.

Pass a generated guide. Start the web launcher on port 1421 for the initial
cache fill. An isolated profile and local synthetic signals are used.
"""
from pathlib import Path
import sys

from jp_all_phrases import SCALES
from jp_phrase_audio import on_cue, write_scale
from next_driver import UI, demo, expect
from next_lessons import local
from offline_jp_upgrade import signatures

ROOT = "http://127.0.0.1:1421/"
BPM, BEATS, NOTES = SCALES[10]


def short_clip(file, _):
    write_scale(file, NOTES, 60 * BEATS / BPM, .133, attack=285, release=410)


def verify(guide):
    with demo(390, 844, keep_context=True, service_workers="allow", mic_source=short_clip) as first:
        initial = first.p
        assert initial.url == ROOT
        ctx = initial.context
        initial.evaluate("""async () => {
            await navigator.serviceWorker.register('/sw.js')
            await navigator.serviceWorker.ready
        }""")
        initial.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'", timeout=65000)
        initial.close()
        ctx.set_offline(True)
        ctx.set_default_timeout(18000)
        ctx.on("weberror", lambda exc: first.errors.append(str(exc.error)))
        ctx.on("request", lambda request: first.errors.append(request.url)
               if request.url.startswith("http") and not request.url.startswith(ROOT) else None)
        ctx.add_init_script("""if (navigator.mediaDevices) {
            const media = navigator.mediaDevices
            const get = media.getUserMedia.bind(media)
            window.micCount = 0
            media.getUserMedia = (...args) => { window.micCount++; return get(...args) }
        }""")
        book = ctx.new_page()
        book.goto(guide.resolve(strict=True).as_uri())
        row = book.locator(".song").nth(10)
        title = row.locator("h3").inner_text()
        with ctx.expect_page() as opened:
            row.locator(".web-search").click()
        page = opened.value
        first.p = page
        a = UI(page, first.folder, first.errors)
        expect(a.search).to_have_value(title, timeout=18000)
        assert page.url == ROOT
        assert page.evaluate("!navigator.onLine && !!navigator.serviceWorker.controller && !window.opener")
        a.search.press("Enter")
        tool = a.tool
        expect(tool.locator(".jp-songs select")).to_have_value('10')
        a.button("이 소절로 시작").click()
        expect(tool.locator(".jp-origin")).to_contain_text(title)
        assert page.evaluate("window.micCount") == 0
        assert not a.takes()

        on_cue(a)
        a.button("● 소절 녹음").click()
        review = tool.locator(".jp-review")
        expect(review).to_contain_text("음정 확인 0/10", timeout=22000)
        held = tool.locator(".jp-units [data-unverified]")
        expect(held).to_have_count(10)
        held.nth(1).click()
        original = a.takes()[0]
        a.textbutton("느리게 준비").click()
        expect(tool.locator(".jp-preview-rate")).to_contain_text("154 → 120 BPM")
        a.button("이 소절로 시작").click()
        write_scale(a.folder / "input.wav", NOTES, 60 * BEATS / 120, .0857, attack=720, release=1120)
        on_cue(a)
        a.button("● 소절 녹음").click()
        expect(review).to_contain_text("음정 확인 10/10", timeout=24000)
        expect(held).to_have_count(0)
        a.button("이전 곡으로 돌아가기").click()
        expect(held.nth(1)).to_have_attribute("aria-pressed", "true")
        expect(review).to_contain_text("음정 확인 0/10")
        a.textbutton("이 모라에 질문").click()
        expect(tool).to_have_attribute("data-tool", "K04")
        question = "이 길이로 소리를 이어도 되나요?"
        tool.get_by_label("시간에 남길 질문").fill(question)
        a.button("이 구간에 질문 남기기").click()
        expect(tool).to_contain_text("자동 전송되지 않습니다")
        item = next(e for e in local(page)["entries"] if e["tool"] == "K04")
        assert item["take"] == original["id"] and item["text"] == question
        a.button("← 일본어 소절로 돌아가기").click()
        expect(held.nth(1)).to_have_attribute("aria-pressed", "true")
        a.button("▶ 내 녹음").click()
        expect(tool.locator(".tool-stop")).to_contain_text("내 녹음")
        tool.locator(".tool-stop").click()
        a.shot("offline-return")
        before = signatures(page)
        records = a.takes()
        assert len(before) == len(records) == 2 and original in records
        assert page.evaluate("window.micCount") == 2
        page.close()
        book.close()

        cold = ctx.new_page()
        first.p = cold
        response = cold.goto(ROOT)
        assert response.from_service_worker
        cold.locator(".studio").wait_for()
        assert cold.evaluate("!navigator.onLine && window.micCount === 0")
        assert signatures(cold) == before
        assert UI(cold, first.folder, first.errors).takes() == records
        assert item in local(cold)["entries"]
        print("Offline guide → JP → 154/120 BPM → restore → K04 → playback → cold reopen OK")
        print("Two takes and question preserved, no off-device traffic or unsolicited microphone use")


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
