"""Exercise the JP and N131 explanations with isolated, synthetic audio.

Chromium is muted and only receives its own virtual input. The two samples
are deliberate edge cases, never taken from a singer's recording.
"""
from array import array
import math
import sys
import wave

from jp_phrase_audio import on_cue
from next_driver import demo, expect


def generate(path, loud):
    rate = 44100
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, rate, 0, "NONE", ""))
        if not loud:
            stream.writeframes(bytes(2 * rate * 6))
            return
        signal = array("h", (
            max(-32768, min(32767, round(66000 * math.sin(2 * math.pi * i * 330 / rate))))
            for i in range(rate)
        ))
        if sys.byteorder != "little":
            signal.byteswap()
        stream.writeframes(signal.tobytes() * 6)


def verify(locale, start, loud, reason, status):
    def mic(file, _):
        generate(file, loud)

    with demo(320, 640, locale=locale, mic_source=mic) as app:
        page, tool = app.p, app.tool
        app.open("JP")
        tool.locator(".jp-songs select").select_option("10")
        app.button(start).click()
        on_cue(app)
        tool.locator(".jp-primary button.primary").first.click()
        expect(page.locator(".record-btn.recording")).to_be_visible(timeout=10000)
        review = tool.locator(".jp-review")
        expect(review).to_be_visible(timeout=28000)
        expect(review).to_contain_text(status)
        expect(review).to_contain_text("0/10")
        expect(tool.locator(".jp-units [data-revisit]")).to_have_count(0)
        expect(tool.locator(".jp-units [data-unverified]")).to_have_count(10)
        expect(tool.locator(".jp-units [data-kind=stop][data-unverified]")).to_have_count(0)
        expect(page.locator(".record-btn.recording")).to_have_count(0)
        records = app.takes()
        assert len(records) == 1 and records[0].get("match") is None
        key = "loud" if loud else "silent"
        for name in ("JP", "N131"):
            if name == "N131":
                app.open("N131")
                expect(tool.locator(".heard-note")).to_contain_text(status)
            hint = tool.locator(".phrase-check")
            clipped = tool.locator(".phrase-clipped")
            if loud:
                expect(clipped).to_contain_text(reason)
                expect(hint).to_have_count(0)
                target = clipped
            else:
                expect(clipped).to_have_count(0)
                summary = hint.locator("summary")
                expect(summary).to_contain_text(reason)
                summary.focus()
                summary.press("Enter")
                expect(hint.locator("p").first).to_be_visible()
                assert all(str(n) in hint.inner_text() for n in (118, 65, 0))
                target = hint
            target.evaluate("el => el.scrollIntoView({block:'center'})")
            page.wait_for_timeout(320)
            assert target.evaluate("el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1")
            app.shot(f"jp-{name}-{locale}-{key}")
        assert app.takes() == records
        assert not page.locator(".record-btn.recording").count()
        print(locale, "JP N131", key, "held with no error label, local explanation and one unchanged take OK", flush=True)


if __name__ == "__main__":
    for language, start, silent, loud, status in (
        ("ko-KR", "이 소절로 시작", "가이드와 동시에 잡힌 음높이가 없어요", "입력을 낮추고", "구간 판정 보류"),
        ("ja-JP", "この一節で開始", "同時に音程を確認できませんでした", "入力レベルを下げて", "区間の判定を保留"),
        ("en-US", "Use this phrase", "No simultaneous pitch readings", "Lower the microphone level", "Passage on hold"),
    ):
        verify(language, start, False, silent, status)
        verify(language, start, True, loud, status)
