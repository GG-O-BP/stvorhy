"""Navigate the optional practice panels using their visible headings."""


def expand(page, title):
    header = page.locator(".coach-fold > summary").get_by_text(title, exact=True)
    header.wait_for()
    if not header.evaluate("heading => heading.closest('details').open"):
        header.click()
    page.locator(".coach-fold[open] > summary").get_by_text(title, exact=True).wait_for()


def check_sections(width, height):
    from next_driver import demo, expect

    with demo(width, height, reduced_motion="reduce") as a:
        page = a.p
        key = page.keyboard.press
        panel = page.locator(".dialog-body")
        expect(page.locator(".record-btn")).to_be_in_viewport()
        expect(page.locator(".monitor")).not_to_be_visible()
        expect(page.locator(".timeline")).not_to_be_visible()
        a.button("트레이닝").click()
        controls = panel.locator(".drill-settings")
        tempo = controls.locator("input").nth(1)
        expect(tempo).not_to_be_visible()
        controls.locator("summary").press("Enter")
        tempo.press("ArrowRight")
        controls.locator("summary").press("Space")
        expect(controls.locator("summary")).to_contain_text("85 BPM")
        expect(tempo).not_to_be_visible()
        key("Escape")
        a.button("오늘").click()
        tabs = panel.locator(".coach-tabs")
        title = panel.locator(".coach-fold > summary").filter(has_text="오늘의 목표")
        field = panel.get_by_label("한 가지 바꿔 볼 소리")
        expect(field).not_to_be_visible()
        title.press("Enter")
        key("Tab")
        expect(field).to_be_focused()
        field.fill("짧은 첫 음")
        title.press("Space")
        expect(field).not_to_be_visible()
        title.press("Enter")
        expect(field).to_have_value("짧은 첫 음")
        tabs.get_by_text("훈련", exact=True).click()
        expect(panel.locator(".coach-fold[open]")).to_have_count(0)
        expect(panel.get_by_label("음형 이름", exact=True)).not_to_be_visible()
        a.button("이 화면의 도구 찾기").click()
        panel.locator(".coach-index").get_by_role(
            "button", name="건반으로 음형 만들기", exact=True
        ).press("Enter")
        target = panel.locator(".coach-fold > summary").filter(has_text="건반으로 음형 만들기")
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()
        expect(panel.get_by_label("음형 이름", exact=True)).to_be_visible()
        tabs.get_by_text("오늘", exact=True).click()
        expect(field).to_be_visible()
        expect(field).to_have_value("짧은 첫 음")
        tabs.get_by_text("곡 연습", exact=True).click()
        expect(panel.get_by_role("button", name="곡 불러오기", exact=True)).to_be_visible()
        expect(panel.locator(".coach-fold[open]")).to_have_count(0)
        assert panel.evaluate("e=>e.scrollWidth <= e.clientWidth+1")
        assert not a.takes()


if __name__ == "__main__":
    for size in ((320, 640), (390, 844), (1380, 910)):
        check_sections(*size)
    print("Idle transport, settings, keyboard, section focus and form state OK")
