"""Exercise the practice index, cue audition and acoustic navigation with local synthetic data."""
from next_driver import demo, expect
from views import FIXTURE, SIZES


def index():
    with demo(1380, 910, reduced_motion="reduce") as app:
        page = app.p
        tabs = page.locator("header .view-tabs")
        for item in tabs.get_by_role("tab").all():
            assert not item.inner_text() and item.get_attribute("aria-label") == item.get_attribute("title")
            expect(item.locator("svg")).to_be_visible()
        expect(tabs).to_have_attribute("aria-orientation", "horizontal")
        origin = tabs.bounding_box()
        for control in page.locator("header button").all():
            expect(control).to_be_in_viewport(ratio=1)
        assert not page.locator(".monitor-key").inner_text()
        assert not page.locator(".record-btn").inner_text()
        for key, layout in (("ArrowRight", "spectrum"), ("End", "tract"), ("ArrowLeft", "combined"),
                            ("ArrowLeft", "spectrum"), ("Home", "pitch")):
            page.locator("header [role=tab][aria-selected=true]").press(key)
            target = page.locator("#view-" + layout)
            expect(target).to_be_focused()
            expect(target).to_have_attribute("aria-selected", "true")
            assert tabs.bounding_box() == origin
        entry = app.button("트레이닝")
        expect(entry).to_have_count(1)
        expect(entry.locator("svg")).to_be_visible()
        assert not entry.inner_text()
        expect(page.locator("main")).not_to_contain_text("옥타브 아르페지오")
        width = page.locator("main > .wrap").evaluate("el => el.clientWidth")
        expect(page.locator(".desk")).to_have_js_property("clientWidth", width)
        entry.press("Enter")
        drills = page.locator("dialog .drills button")
        expect(drills).to_have_count(8)
        drills.filter(has_text="옥타브 아르페지오").press("Enter")
        expect(page.locator(".drills button[aria-pressed=true]")).to_contain_text("옥타브 아르페지오")
        expect(page.locator(".drill-preview b")).to_have_text("C4 – C5")
        page.locator(".drill-settings summary").click()
        page.locator(".drill-settings input").first.fill("62")
        expect(page.locator(".drill-preview b")).to_have_text("D4 – D5")
        page.keyboard.press("Escape")
        expect(entry).to_be_focused()
        directory = page.locator(".directory-list button")
        groups = directory.evaluate_all("""rows => rows.map(el => [el.dataset.group, Number(el.querySelector('small').textContent)])""")
        assert len(groups) == 12
        tools = set()
        for group, count in groups:
            link = page.locator(f'.directory-list [data-group="{group}"]')
            link.press("Enter")
            expect(page.locator(".tool-categories button[aria-pressed=true]")).to_be_focused()
            results = page.locator(".tool-matches [data-open]")
            expect(results).to_have_count(count)
            tools.update(results.evaluate_all("els => els.map(e=>e.dataset.open)"))
            page.keyboard.press("Escape")
            expect(link).to_be_focused()
        page.keyboard.press("Control+k")
        expect(app.search).to_be_focused()
        all_tools = page.locator(".tool-groups [data-open]").evaluate_all("els => els.map(e=>e.dataset.open)")
        assert tools == set(all_tools) and len(tools) == sum(count for _, count in groups)
        print("Drill settings, keyboard focus, categories and search agree on", len(tools), "tools")
        page.keyboard.press("Escape")
        page.evaluate(FIXTURE, 6.4)
        page.reload()
        app.button("레슨 기록").click()
        app.button("열기").click()
        timeline = page.locator(".timeline input")
        timeline.fill("2.42")
        expect(page.locator("main")).not_to_contain_text("옥타브 아르페지오")
        pitch = page.locator(".desk > .pitch")
        expect(pitch).to_have_js_property("clientWidth", width)
        entry.click()
        drills.filter(has_text="롱톤").click()
        app.button("연습 시작").click()
        expect(page.locator(".now strong")).to_have_text("롱톤")
        app.button("일시 정지").click()
        app.button("곡으로 복귀").click()
        expect(page.locator(".now strong")).to_have_text("가나 발음 · 합성 검사")
        expect(timeline).to_have_value("2.42")
        print("Full-width pitch and return to the same position after a drill OK")


def score():
    with demo(390, 844, reduced_motion="reduce", has_touch=True) as app:
        page = app.p
        expect(page.locator(".view-tabs")).to_have_attribute("aria-orientation", "horizontal")
        # Hold a symbol to learn what it does. The trailing click must not fire.
        session = page.context.new_cdp_session(page)
        box = app.button("트레이닝").bounding_box()
        x, y = (box[k] + box[s] / 2 for k, s in (("x", "width"), ("y", "height")))
        session.send("Input.dispatchTouchEvent", {"type":"touchStart", "touchPoints":[{"x":x, "y":y}]})
        expect(page.locator(".icon-hint")).to_have_text("트레이닝")
        session.send("Input.dispatchTouchEvent", {"type":"touchEnd", "touchPoints":[]})
        page.wait_for_timeout(100)
        expect(page.locator("dialog")).not_to_be_visible()
        app.button("트레이닝").tap()
        expect(page.locator("dialog")).to_be_visible()
        page.keyboard.press("Escape")
        session.detach()
        page.evaluate(FIXTURE, 6.4)
        page.reload()
        app.button("레슨 기록").click()
        for label in ("녹음 삭제", "열기", "비교"):
            action = app.button(label)
            expect(action.locator("svg")).to_be_visible()
            assert not action.inner_text()
        app.button("녹음 삭제").tap()
        expect(app.button("삭제 확인")).to_be_visible()
        app.button("열기").click()
        timeline = page.locator(".timeline input")
        timeline.fill("2.28")
        cue = page.locator(".note-sequence [aria-current=true]")
        expect(cue.locator("span")).to_have_text("에")
        expect(cue.locator("small")).to_have_text("G4")
        gaps = page.locator('.note-sequence [data-offset="-1"] .cue-print g path').first.get_attribute("d")
        assert gaps.count("M") == 2, gaps
        for w, h in SIZES:
            page.set_viewport_size(dict(width=w, height=h))
            page.evaluate("document.fonts.ready")
            page.wait_for_timeout(90)
            hit = page.locator(".cue-listen").evaluate("""el => {
              const r=el.getBoundingClientRect()
              return Math.min(r.width,r.height)>=24 && el.contains(document.elementFromPoint(
                r.left+r.width/2,r.top+r.height/2))
            }""")
            assert hit, (w, h)
        page.set_viewport_size(dict(width=390, height=844))
        page.locator("button[title='레슨 노트']:visible").first.tap()
        expect(app.button("저장").locator("svg")).to_be_visible()
        assert not app.button("저장").inner_text()
        page.keyboard.press("Escape")
        app.button("이 음절 반복").tap()
        loop = page.locator(".loopbar").inner_text()
        page.locator(".cue-listen").tap()
        expect(app.button("일시 정지")).to_be_visible()
        expect(app.button("재생")).to_be_visible()
        assert abs(float(timeline.input_value()) - 2.03) < .001
        expect(cue.locator("span")).to_have_text("에")
        assert loop == page.locator(".loopbar").inner_text()
        app.shot("repeat-cue")
        page.get_by_role("tab",name="스펙트로그램-파형",exact=True).tap()
        for name in ("metrics","harmonics","region","vowels","evidence","signals"):
            link = page.locator(f'.lab-index button[aria-controls="lab-{name}"]')
            link.press("Enter")
            target = page.locator("#lab-" + name)
            if name in ("metrics","signals"):
                expect(target).to_be_focused()
            else:
                expect(target.locator(":scope > summary")).to_be_focused()
                assert target.evaluate("el=>el.open")
            expect(target).to_be_in_viewport()
            expect(link).to_be_in_viewport()
            app.shot("lab-" + name)
        assert abs(float(timeline.input_value()) - 2.03) < .001
        print("Syllable, missing frames, one-shot return, loop and six analysis destinations OK")


if __name__ == "__main__":
    index()
    score()
