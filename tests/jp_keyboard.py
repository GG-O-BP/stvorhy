"""Reach a song, its individual sounds, K04 and the same selection without a pointer.

Use only real sequential key events for focus changes. The generated test tone
does not follow the piano, so the test does not assume a particular score.
"""
from next_driver import demo, expect
from next_lessons import local


def find(a):
    page, tool = a.p, a.tool
    key = page.keyboard.press
    key("Control+k")
    expect(a.search).to_be_focused()
    page.keyboard.insert_text("촉음 연습")
    key("Enter")
    expect(tool.locator("h3").first).to_be_focused()
    expect(tool.locator(".jp-preview button")).to_have_count(11, timeout=12000)
    key("Tab")
    skip = tool.locator(".jp-skip")
    expect(skip).to_be_focused()
    page.wait_for_timeout(220)
    assert skip.evaluate("""e => {
        const r = e.getBoundingClientRect(), header = e.parentElement
        const help = header.querySelector('.tool-help').getBoundingClientRect()
        const h = header.querySelector('h3').getBoundingClientRect()
        return e.clientHeight >= e.scrollHeight-1 && e.clientWidth >= e.scrollWidth-1
            && r.right <= help.left && r.right >= h.right-1 && r.left <= h.left+1
            && r.bottom >= h.bottom-1 && r.top <= h.top+1
            && e === document.elementFromPoint(r.left+r.width/2, r.top+r.height/2)
    }"""), skip.bounding_box()
    a.shot("shortcut-" + str(page.viewport_size["width"]) + "-" + page.evaluate("document.documentElement.lang"))
    key("Enter")
    piano = tool.locator(".jp-example .jp-primary button").first
    expect(piano).to_be_focused()
    expect(piano).to_be_in_viewport()
    assert not tool.locator(".tool-stop").count()
    assert not page.locator(".record-btn.recording").count()
    assert not a.takes()


def explore(a, name):
    page, tool = a.p, a.tool
    key = page.keyboard.press
    row = tool.locator(".jp-preview")
    expect(row).to_have_attribute("role", "toolbar")
    hint = tool.locator(".jp-key-hint")
    expect(hint).not_to_be_visible()
    key("Shift+Tab")
    buttons = row.locator("button")
    expect(buttons.nth(1)).to_be_focused()
    expect(hint).to_be_visible()
    expect(hint).to_contain_text("Enter")
    for command, target in [
        ("ArrowLeft", 0), ("ArrowLeft", 0), ("End", 10), ("ArrowRight", 10),
        ("Home", 0), ("ArrowRight", 1), ("ArrowRight", 2)
    ]:
        key(command)
        expect(buttons.nth(target)).to_be_focused()
        expect(buttons.nth(1)).to_have_attribute("aria-pressed", "true")
        expect(row.locator("button[tabindex='0']")).to_have_count(1)
        expect(tool.locator(".tool-stop")).to_have_count(0)
    assert hint.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    a.shot("explore-" + name)
    key("Tab")
    expect(tool.locator(".jp-primary button").first).to_be_focused()
    expect(hint).not_to_be_visible()
    # Leaving the row without choosing keeps the singer's previous target.
    key("Shift+Tab")
    expect(buttons.nth(1)).to_be_focused()
    key("Tab")


def practice(width, height):
    with demo(width, height, reduced_motion="reduce") as a:
        page, tool = a.p, a.tool
        key = page.keyboard.press

        def tabs(target, limit):
            for n in range(limit + 1):
                if target.evaluate("e => e === document.activeElement"):
                    return n
                if n < limit:
                    key("Tab")
            raise AssertionError(("Beyond tab budget", target.inner_text(), limit))

        find(a)
        assert tabs(a.button("이 소절로 시작"), 1) == 1
        key("Enter")
        expect(tool.locator(".jp-studio > .jp-primary button").first).to_be_focused()
        assert tabs(a.button("● 소절 녹음"), 1) == 1
        key("Enter")
        expect(page.locator(".record-btn.recording")).to_be_visible(timeout=10000)
        expect(tool.locator(".jp-review")).to_be_visible(timeout=25000)
        expect(tool.locator("h3").first).to_be_focused()
        key("Tab")
        expect(tool.locator(".jp-skip")).to_be_focused()
        key("Enter")
        expect(a.button("▶ 내 녹음")).to_be_focused()
        key("Tab")
        expect(a.button("● 다시 부르기")).to_be_focused()
        row = tool.locator(".jp-units")
        active = row.locator("[aria-pressed=true]")
        expect(active).to_have_text("っ")
        tabs(active, 10)
        key("End")
        expect(row.locator("button").last).to_be_focused()
        expect(active).to_have_text("っ")
        key("Enter")
        expect(row.locator("button").last).to_have_attribute("aria-pressed", "true")
        key("Home")
        key("ArrowRight")
        key("Space")
        expect(active).to_have_text("っ")
        assert not tool.locator(".tool-stop").count()
        count = tabs(a.textbutton("이 모라에 질문"), 6)
        key("Enter")
        expect(tool).to_have_attribute("data-tool", "K04")
        expect(tool.locator("h3").first).to_be_focused()
        tabs(tool.get_by_label("시간에 남길 질문"), 7)
        question = "소리 길이는 어떤가요?"
        page.keyboard.insert_text(question)
        key("Tab")
        expect(a.button("이 구간에 질문 남기기")).to_be_focused()
        key("Enter")
        back = a.button("← 일본어 소절로 돌아가기")
        expect(back).to_be_focused()
        expect(back).to_be_in_viewport()
        a.shot("after-save-" + str(width))
        assert any(x.get("text") == question for x in local(page)["entries"])
        key("Enter")
        expect(active).to_have_text("っ")
        assert len(a.takes()) == 1 and not page.locator(".record-btn.recording").count()
        print(width, "Tab counts to start, question and back:", 2, count, 0, flush=True)


if __name__ == "__main__":
    for locale in ("ko-KR", "ja-JP", "en-US"):
        with demo(320, 640, locale=locale) as a:
            find(a)
            explore(a, locale)
            print(locale, "Tab, arrow keys, Home/End, activation and focus recovery OK", flush=True)
    for size in ((390, 844), (320, 640), (1380, 910)):
        practice(*size)
