"""Capture only the practice controls in a new synthetic profile for the local guide."""
import argparse
from pathlib import Path
from jp_phrase_audio import check_result, with_gap
from next_driver import demo, expect


def capture(folder):
    folder.mkdir(parents=True, exist_ok=False)
    with demo(390, 844, mic_source=with_gap, device_scale_factor=2, reduced_motion="reduce") as a:
        p, t = a.p, a.tool

        def picture(name, part):
            expect(part).to_be_visible()
            part.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
            p.mouse.move(4, 4)
            p.evaluate("() => document.fonts.ready")
            expect(part).to_be_in_viewport(ratio=0.99)
            part.screenshot(path=folder / (name + ".png"), animations="disabled")
            print(name, part.bounding_box(), flush=True)

        a.button("트레이닝").click()
        entry = p.locator(".jp-training")
        picture("start", entry)
        entry.click()
        expect(t).to_have_attribute("data-tool", "JP")
        t.locator(".jp-filter").click()
        picture("sound", t.locator(".jp-songs"))
        t.locator(".jp-topics button").nth(1).click()
        expect(t.locator(".jp-preview [aria-pressed=true]")).to_have_text("っ")
        picture("piano", t.locator(".jp-primary"))
        a.textbutton("건반 듣기").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator(".tool-stop").click()
        a.button("이 소절로 시작").click()
        expect(t.locator(".jp-focus b[lang=ja]").first).to_have_text("っ")
        picture("record", t.locator(".jp-primary"))
        a.button("● 소절 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        # Return to the chosen closure. Follow the review link to inspect the sharp note.
        review = t.locator(".jp-review")
        expect(review).to_be_visible(timeout=22000)
        expect(t.locator(".jp-units button[aria-pressed=true]")).to_have_text("っ")
        review.get_by_role("button", name="し · 여기부터 확인", exact=False).click()
        check_result(t, errors=True)
        picture("listen", t.locator(".jp-review"))
        a.textbutton("가이드 → 내 녹음").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator(".tool-stop").click()
        t.locator(".jp-units button").nth(1).click()
        expect(t.locator(".jp-focus b[lang=ja]").first).to_have_text("っ")
        picture("again", t.locator(".jp-focus"))
        a.button("● 앞뒤 모라와 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t.locator(".jp-review")).to_contain_text("부분 녹음",timeout=22000)
        assert len(a.takes()) == 2
        a.textbutton("이 모라에 질문").click()
        expect(t).to_have_attribute("data-tool","K04")
        q = t.get_by_label("시간에 남길 질문")
        q.fill("っ 앞의 모음을 더 짧게 부를까요?")
        p.mouse.move(4, 4)
        btn = a.button("이 구간에 질문 남기기")
        btn.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        q.blur()
        top = a.button("▶ 질문 구간 듣기").bounding_box()
        below = t.get_by_text("이 기기에만 저장됩니다.",exact=False).first.bounding_box()
        box = t.bounding_box()
        bottom = below["y"] + below["height"]
        assert 0 <= top["y"] < bottom <= 844
        p.screenshot(path=folder / "ask.png", animations="disabled",
                     clip=dict(x=box["x"], y=top["y"], width=box["width"], height=bottom-top["y"]))
        btn.click()
        expect(t.locator("[data-question]")).to_have_count(1)
        a.button("← 일본어 소절로 돌아가기").click()
        expect(t.locator(".jp-units button").nth(1)).to_have_attribute("aria-pressed","true")
        print("JP start, sound, guide, synthetic take, partial retry, timed question and return OK", flush=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path,help="A new folder for the seven PNGs")
    capture(parser.parse_args().output)
