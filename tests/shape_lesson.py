"""A/B editing, transport restoration, standalone quiz and the new guide."""
from pathlib import Path
from tempfile import TemporaryDirectory

from next_driver import demo, expect


def run(width, height):
    with demo(width, height, has_touch=True, reduced_motion="reduce") as app:
        p = app.p
        button = app.button
        button("예시로 보기").click()
        timeline = p.locator(".timeline input")
        if width == 390:
            # The very first sung frame lies below C4. The lead-in reference
            # should agree with the note shown above the three repetitions.
            p.locator(".sound-lesson").click()
            button("바꾼 소리로 연습").click()
            expect(p.locator(".reference-tone")).to_contain_text("첫 음 C4")
            expect(p.locator(".note-sequence")).to_contain_text("C4")
            app.shot("shape-opening")
            button("곡으로 복귀").click()
            expect(timeline).to_have_value("0")
        timeline.fill("2.85")
        p.locator(".sound-lesson").click()
        slider = p.get_by_role("slider", name="강약 조절")
        slider.press("ArrowUp")
        expect(slider).to_have_attribute("aria-valuenow", "-5")
        slider.press("ArrowRight")
        app.shot(f"shape-editor-{width}")
        button("가려 듣기").click()
        expect(button("A 선택")).to_be_disabled()
        for k in "AB":
            button(k).click()
            expect(button(k)).to_have_attribute("aria-pressed", "true")
            expect(button(k)).to_have_attribute("aria-pressed", "false")
            if k == "A":
                expect(button("A 선택")).to_be_disabled()
        button("A 선택").click()
        app.shot(f"shape-answer-{width}")
        button("돌아가서 편집").click()
        button("음높이").click()
        p.get_by_role("slider",name="음높이 조절").fill("65")
        expect(button("가려 듣기")).to_be_enabled(timeout=15000)
        app.shot(f"shape-tune-{width}")
        if width == 390:
            with p.expect_download() as action:
                p.locator(".r-switch button:last-child").click()
            with TemporaryDirectory() as d:
                dst=Path(d)/"exercise.html"
                action.value.save_as(dst)
                q=p.context.browser.new_page()
                q.goto(dst.as_uri())
                for k in "AB":
                    q.get_by_role("button",name=k+" 듣기").click()
                    expect(q.get_by_role("button",name=k+" 듣기")).to_have_attribute("aria-pressed","false")
                q.get_by_role("button",name="B 선택").click()
                expect(q.get_by_role("status")).to_contain_text("+65 ct")
                q.close()
        button("바꾼 소리로 연습").click()
        expect(p.locator(".now")).to_contain_text("+65 ct ×3")
        app.shot(f"shape-guide-{width}")
        button("곡으로 복귀").click()
        expect(timeline).to_have_value("2.85")
        expect(p.locator(".now")).to_contain_text("합성 가이드와 보컬")
        button("이 음 반복").click()
        original=p.locator(".loopbar").inner_text()
        t=timeline.input_value()
        p.locator(".sound-lesson").click()
        button("원래").click()
        p.keyboard.press("Escape")
        expect(timeline).to_have_value(t)
        assert p.locator(".loopbar").inner_text()==original
        print(width,"blind reveal, pitch shift, original, loop and Escape OK")

if __name__ == "__main__":
    for size in ((390,844),(1380,910),(320,640),(844,390)):
        run(*size)
