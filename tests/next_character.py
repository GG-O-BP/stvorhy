"""CV. Original dialogue, synthetic recordings, independent review and local course materials."""
import re
from next_driver import demo, expect
from next_lessons import local


def record(a, side, speech=False):
    p, t = a.p, a.tool
    t.locator(".cv-directions button").nth(side).click()
    expect(p.locator(".record-btn.recording")).to_be_visible(timeout=18000)
    expect(p.locator(".studio")).to_contain_text("캬라보 가창")
    if speech:
        expect(p.locator(".studio")).to_contain_text("목표 없음")
    expect(t.locator(".cv-course")).to_be_visible(timeout=22000)
    expect(t.locator(".cv-playback")).to_be_visible()
    expect(t.locator(".cv-playback button").filter(has_text="▶ " + "AB"[side]).first).to_be_enabled()


def practice():
    with demo() as a:
        p, t = a.p, a.tool
        a.button("트레이닝").click()
        a.button("캬라보 가창").click()
        expect(t).to_have_attribute("data-tool", "CV")
        expect(t.locator(".tool-title h3")).to_have_text("캬라보 가창")
        menu = t.locator("#cv-lessons")
        expect(menu).to_have_value("0")
        expect(menu.locator("option")).to_have_count(9)
        expect(t.locator(".cv-listen button")).to_be_in_viewport()
        a.shot("cv-start")
        note = "첫 こ를 이어 말하기"
        field = t.locator(".cv-reflect input")
        expect(field).not_to_be_visible()
        expect(t.locator(".cv-sources, .next-related")).to_have_count(0)
        expect(t.locator(".cv-directions button").last).to_be_in_viewport()
        t.locator(".cv-reflect summary").click()
        field.fill(note)
        stop = t.locator(".jp-preview button").nth(4)
        stop.click()
        expect(stop).to_have_attribute("aria-pressed", "true")
        expect(t.locator(".tool-stop")).to_be_visible()
        record(a, 0, True)
        expect(t.locator(".cv-turn [aria-current=step]")).to_contain_text("B")
        expect(t.locator(".cv-handoff")).to_be_visible()
        t.locator(".cv-handoff").click()
        expect(t.locator(".tool-stop")).to_contain_text("내 대사 → 건반")
        expect(stop).to_have_attribute("aria-pressed", "true")
        expect(field).to_have_value(note)
        expect(a.button("순서 가려 듣기")).to_have_count(0)
        record(a, 1)
        expect(a.button("순서 가려 듣기")).to_be_in_viewport()
        expect(t.locator(".cv-reflect summary")).to_contain_text("0 / 9")
        spoken, sung = sorted(a.takes(), key=lambda x:x["role"])
        assert spoken["source"] == sung["source"] == "cv1-baseline-60-84-440"
        assert spoken["role"] == "낭독" and spoken["cond"]["intent"] == "낭독 재현"
        assert sung["role"] == "수강생" and sung["cond"]["intent"] == "가창 표현"
        assert spoken["cond"]["guide"] == 0 < sung["cond"]["guide"]
        assert spoken["match"] is None and sung["match"] is None
        a.button("순서 가려 듣기").click()
        result = t.locator(".cv-playback [role=status]")
        expect(result).to_contain_text("어느 쪽")
        a.shot("cv-blind")
        a.button("순서 확인").click()
        expect(result).to_have_text(re.compile("^(A → B|B → A)$"))
        a.button("전체로").click()
        a.button("▶ A → B").click()
        expect(t.locator(".tool-stop")).to_contain_text("A → B")
        t.locator(".cv-tune").click()
        a.field("BPM", 80)
        expect(t.locator(".tool-stop")).to_have_count(0)
        expect(t.locator(".cv-playback")).to_have_count(0)
        a.field("BPM", 84)
        expect(a.button("순서 가려 듣기")).to_be_visible()
        expect(field).to_have_value(note)
        a.button("복습 완료").click()
        expect(t.locator(".cv-reflect summary")).to_contain_text("1 / 9")
        a.button("완료 취소").click()
        expect(t.locator(".cv-reflect summary")).to_contain_text("0 / 9")
        a.button("복습 완료").click()
        reviews = [e for e in local(p)["entries"] if e["tool"] == "CV" and e["tag"] == "review"]
        assert len(reviews) == 1 and reviews[0]["text"] == note and not reviews[0].get("take")
        a.button("다음 단계 →").click()
        expect(menu).to_have_value("1")
        expect(field).to_have_value("")
        expect(t.locator(".cv-playback")).to_have_count(0)
        t.locator(".cv-reflect summary").click()
        field.fill("안심할 때는 이어 말하기")
        a.button("메모 저장").click()
        menu.select_option("4")
        t.locator(".cv-cue summary").click()
        expect(t.locator(".cv-cue")).to_contain_text("안심할 때는 이어 말하기")
        expect(t.locator(".cv-reflect summary")).to_contain_text("1 / 9")
        p.reload()
        p.locator(".studio").wait_for()
        a.open("CV")
        expect(menu).to_have_value("1")
        menu.select_option("0")
        expect(field).to_have_value(note)
        expect(a.button("순서 가려 듣기")).to_be_visible()
        t.locator(".cv-check button").click()
        expect(menu).to_have_value("1")
        expect(t.locator(".cv-steps button").first).to_have_attribute("data-done","true")
        menu.select_option("8")
        t.locator(".cv-navigation [data-related=JP]").click()
        expect(t).to_have_attribute("data-tool", "JP")


def return_to_song():
    with demo(844, 390) as a:
        p, t = a.p, a.tool
        a.practice()
        original = t.locator(".jp-focus").text_content()
        a.open("CV")
        t.locator("#cv-lessons").select_option("8")
        record(a, 1)
        solo = a.takes()[0]
        assert solo["cond"]["intent"] == "가창 표현" and solo["cond"]["guide"] == 0
        t.locator("#cv-lessons").select_option("3")
        record(a, 0, True)
        rhythm = next(take for take in a.takes() if "pulse" in take["source"])
        assert rhythm["role"] == "낭독" and rhythm["cond"]["guide"] > 0
        p.locator(".dialog-body .return-song").click()
        a.open("JP")
        expect(t.locator(".jp-focus")).to_have_text(original)


def offline():
    with demo(320, 640, service_workers="allow", permissions=[]) as a:
        p, t = a.p, a.tool
        p.evaluate("navigator.serviceWorker.register('/sw.js').then(()=>true)")
        p.wait_for_function("!!navigator.serviceWorker.controller", timeout=150000)
        p.context.set_offline(True)
        p.reload()
        p.locator(".studio").wait_for()
        a.open("CV")
        expect(t.locator(".cv-listen button")).to_be_in_viewport()
        t.locator(".cv-directions button").first.click()
        expect(t.locator(".jp-mic-notice")).to_be_visible(timeout=16000)
        assert not a.takes()
        t.locator(".cv-listen button").first.click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator("#cv-lessons").select_option("7")
        expect(t.locator(".jp-preview button")).to_have_count(15)
        t.locator(".cv-reflect summary").click()
        a.button("복습 완료").click()
        expect(t.locator(".cv-reflect summary")).to_contain_text("1 / 9")
        assert not a.takes()


def layouts():
    for locale in ["ko-KR", "ja-JP", "en-US"]:
        with demo(320, 640, permissions=[], locale=locale) as a:
            p,t = a.p, a.tool
            a.open("CV")
            expect(t.locator(".cv-course a")).to_have_count(0)
            for index in range(9):
                t.locator("#cv-lessons").select_option(str(index))
                expect(t.locator(".cv-reflect input")).not_to_be_visible()
                expect(t.locator(".cv-settings")).to_have_count(0)
                t.locator(".cv-tune").click()
                expect(t.locator(".cv-settings input[type=number]")).to_have_count(2)
                t.locator(".cv-settings input[type=checkbox]").check()
                expect(t.locator(".jp-sheet [lang=ja-Latn]")).to_have_count(2 if index == 7 else 1)
                t.locator(".cv-settings input[type=checkbox]").uncheck()
                expect(t.locator(".jp-sheet [lang=ja-Latn]")).to_have_count(0)
                t.locator(".cv-reflect summary").click()
                assert p.locator(".dialog-body").evaluate("e=>e.scrollWidth<=e.clientWidth"), (index,locale)
                expect(t.locator(".cv-course")).not_to_contain_text("|")
            assert not a.takes()


if __name__ == "__main__":
    practice()
    return_to_song()
    offline()
    layouts()
    print("CV practice, A/B, local review, offline, microphone denial and 3 locales passed")
