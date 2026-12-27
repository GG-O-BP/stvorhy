"""Exercise CV with a synthetic microphone and locally generated reference audio."""
from next_driver import demo, expect, signal
from next_lessons import local


def enter(a):
    a.open("CV")
    a.tool.locator(".cv-mode button").last.click()
    expect(a.tool.locator(".cv-editor")).to_be_visible()


def create(a, name="별빛 수사관", clip=False):
    t = a.tool
    t.locator(".cv-editor input").first.fill(name)
    t.locator(".cv-editor select").first.select_option("1")
    t.locator(".cv-lines summary").click()
    details = t.locator(".cv-lines input")
    details.first.fill("길 잃은 친구를 안심시키며")
    details.nth(1).fill("기/다/려")
    details.nth(2).fill("같이 가자")
    if clip:
        ref = a.folder / "guide.wav"
        signal(ref, (275,), 3)
        t.locator(".cv-reference input[type=file]").set_input_files(ref)
        expect(t.locator(".cv-actions .primary")).to_be_disabled()
        a.field("시작 (초)", 0.5)
        a.field("끝 (초)", 1.5)
        a.button("구간 사용").click()
        expect(t.locator(".cv-editor")).to_contain_text("275 Hz")
    t.locator(".cv-actions .primary").click()
    expect(t.locator("#cv-stage")).to_have_value("speak")
    expect(t.locator(".cv-card")).to_contain_text("기 다 려")
    expect(t.locator(".cv-steps button")).to_have_count(8)
    expect(t.locator(".cv-steps [aria-current=step]")).to_have_text("1")
    expect(t.locator(".cv-turn [aria-current=step]")).to_contain_text("A")


def record(a, side):
    t, p = a.tool, a.p
    t.locator(".cv-directions button").nth(side).click()
    expect(p.locator(".record-btn.recording")).to_be_visible(timeout=18000)
    expect(p.locator(".cv-live progress")).to_be_visible()
    expect(t.locator(".cv-playback")).to_be_visible(timeout=22000)
    expect(a.button("▶ " + "AB"[side])).to_be_enabled()
    expect(t.locator(".cv-evidence")).to_be_visible()


def practice():
    with demo() as a:
        p, t = a.p, a.tool
        a.practice()
        enter(a)
        create(a, clip=True)
        first = t.locator(".cv-target select").input_value()
        stage, axis = t.locator("#cv-stage"), t.locator(".cv-axis select")
        expect(axis).to_have_value("4")
        a.button("목표 듣기").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        expect(t.locator(".cv-sample .cv-wave line")).to_have_count(1)
        record(a, 0)
        expect(t.locator(".cv-turn [aria-current=step]")).to_contain_text("B")
        expect(t.locator(".cv-clips .cv-wave")).to_have_count(1)
        t.get_by_label("B 녹음 직전에 목표 듣기").check()
        record(a, 1)
        expect(t.locator(".cv-turn [aria-current=step]")).to_have_count(0)
        expect(t.locator(".cv-clips .cv-wave")).to_have_count(2)
        expect(t.locator(".cv-check button")).to_be_visible()
        assert sum(v["cond"].get("aid") == "목표 음성 후" for v in a.takes()) == 1
        assert len(a.takes()) == 2
        assert all(v["role"] == "낭독" and v["cond"]["guide"] == 0 for v in a.takes())
        a.button("순서 가려 듣기").click()
        expect(t.locator(".cv-evidence")).to_have_count(0)
        a.button("순서 확인").click()
        a.button("▶ 목표 → B").click()
        expect(t.locator(".tool-stop")).to_contain_text("목표 → B")
        a.button("▶ 첫소리 비교").click()
        expect(t.locator(".tool-stop")).to_contain_text("첫소리 비교")
        a.button("▶ 말끝 비교").click()
        expect(t.locator(".tool-stop")).to_contain_text("말끝 비교")
        t.locator(".cv-evidence input").check()
        expect(t.locator(".cv-evidence .cv-tip")).to_be_visible()
        t.locator(".cv-evidence summary").click()
        expect(t.locator(".cv-evidence .tool-trace [data-series]")).to_have_count(2)
        expect(t.locator(".cv-evidence table")).to_contain_text("275")
        expect(t.locator(".cv-evidence table")).to_contain_text("220")
        t.locator(".cv-evidence .cv-contour").scroll_into_view_if_needed()
        assert p.locator(".dialog-body").evaluate("e=>e.scrollWidth<=e.clientWidth")
        a.shot("focus-speech-comparison")
        cue = t.locator(".cv-evidence .cv-tip p").inner_text()
        t.locator(".cv-evidence .cv-tip button").click()
        expect(p.locator(".record-btn.recording")).to_be_visible(timeout=18000)
        expect(p.locator(".run-status")).to_contain_text(cue)
        expect(t.locator(".cv-playback details")).to_be_visible(timeout=22000)
        assert any(v["cond"].get("instruction") == "B · " + cue for v in a.takes())
        assert len(a.takes()) == 3
        t.locator(".cv-reflect summary").click()
        memo = "처음에는 작은 음으로 이어 본다"
        t.locator(".cv-reflect input").fill(memo)
        a.button("복습 완료하고 다음").click()
        expect(stage).to_have_value("isolate")
        expect(t.locator(".cv-steps button").first).to_have_attribute("data-done","true")
        expect(t.locator(".cv-reflect summary")).to_contain_text("1 / 8")
        t.locator(".cv-steps button").first.press("Enter")
        expect(stage).to_have_value("speak")
        expect(t.locator(".cv-reflect input")).to_have_value(memo)
        a.button("추가").click()
        create(a, "다른 인물")
        expect(t.locator(".cv-playback")).to_have_count(0)
        expect(a.button("목표 듣기")).to_have_count(0)
        expect(t.locator(".cv-reflect summary")).to_contain_text("0 / 8")
        t.locator(".cv-target select").select_option(first)
        expect(t.locator(".cv-reflect input")).to_have_value(memo)
        expect(a.button("목표 듣기")).to_be_visible()
        expect(a.button("순서 가려 듣기")).to_be_visible()
        t.locator(".cv-steps button").nth(1).click()
        expect(stage).to_have_value("isolate")
        axis.select_option("3")
        expect(t.locator(".cv-card strong")).to_have_text("나 니 나 니")
        expect(t.locator(".cv-notes")).to_have_count(0)
        axis.select_option("0")
        expect(t.locator(".cv-card strong")).to_have_text("미 마 미 마")
        stage.select_option("bridge")
        a.button("▶ 내 배역 대사").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator(".cv-notes button").nth(1).click()
        expect(t.locator(".cv-notes button[aria-current]")).to_have_count(1)
        record(a, 1)
        expect(stage).to_have_value("bridge")
        expect(axis).to_have_value("0")
        expect(t.locator(".cv-notes button").nth(1)).to_have_attribute("aria-pressed", "true")
        expect(t.locator(".cv-evidence")).to_contain_text("ct")
        a.button("이 음 앞뒤 듣기").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        a.shot("focus-melody")
        sung = next(x for x in a.takes() if x["role"] == "수강생")
        assert sung["cond"]["guide"] > 0 and sung["source"].startswith("cv2-")
        stage.select_option("recall")
        expect(t.locator(".cv-card strong")).to_have_text("같이 가자")
        expect(t.get_by_label("B 녹음 직전에 목표 듣기")).to_have_count(0)
        record(a, 1)
        solo = next(x for x in a.takes() if "recall" in x["source"])["cond"]
        assert solo["guide"] == 0 and not solo.get("aid")
        stage.select_option("song")
        a.button("연습 전 곡으로").click()
        expect(t.locator(".cv-source input")).to_have_count(2)
        a.field("끝 (초)", 2)
        a.shot("focus-song")
        record(a, 0)
        record(a, 1)
        expect(a.button("순서 가려 듣기")).to_be_visible()
        song = [v for v in a.takes() if not v["source"].startswith("cv2-")]
        assert len(song) == 2 and song[0]["source"] == song[1]["source"]
        assert all(v["cond"]["range"] == [0, 2] for v in song)
        a.field("끝 (초)", 3)
        expect(t.locator(".cv-playback")).to_have_count(0)
        a.field("끝 (초)", 2)
        expect(a.button("순서 가려 듣기")).to_be_visible()
        assert len([e for e in local(p)["entries"] if e["tag"] == "target" and e["tool"] == "CV"]) == 2
        p.reload()
        p.locator(".studio").wait_for()
        a.open("CV")
        expect(t.locator(".cv-target select")).to_have_value(first)
        stage.select_option("speak")
        axis.select_option("4")
        expect(a.button("목표 듣기")).to_be_visible()
        expect(a.button("순서 가려 듣기")).to_be_visible()
        a.button("편집").click()
        a.button("목표 삭제").click()
        a.button("삭제 확인").click()
        expect(t.locator(".cv-target option")).to_have_count(1)
        assert len(a.takes()) == 7
        assert not any(e.get("media") for e in local(p)["entries"] if e["tool"] == "CV")


def offline():
    with demo(370, 580, permissions=[], service_workers="allow") as a:
        p, t = a.p, a.tool
        p.evaluate("navigator.serviceWorker.register('/sw.js').then(()=>true)")
        p.wait_for_function("!!navigator.serviceWorker.controller", timeout=150000)
        p.context.set_offline(True)
        p.reload()
        p.locator(".studio").wait_for()
        enter(a)
        silence = a.folder / "silence.wav"
        signal(silence, (0,), 1)
        t.locator(".cv-reference input[type=file]").set_input_files(silence)
        a.button("구간 사용").click()
        expect(t.locator(".cv-reference [role=alert]")).to_contain_text("유성음")
        t.locator(".cv-reference").get_by_role("button", name="취소").click()
        create(a, clip=True)
        p.reload()
        p.locator(".studio").wait_for()
        a.open("CV")
        a.button("목표 듣기").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        assert not a.takes()


def layouts():
    for locale in ["ko-KR", "en-US", "ja-JP"]:
        with demo(320, 640, locale=locale, permissions=[]) as a:
            p, t = a.p, a.tool
            enter(a)
            t.locator(".cv-shape summary").click()
            expect(t.locator(".cv-choices")).to_have_count(7)
            expect(t.locator(".cv-choices input:checked")).to_have_count(7)
            expect(t.locator(".cv-choices .cv-sketch")).to_have_count(21)
            choices = t.locator(".cv-choices").last
            choices.locator("label").first.click()
            expect(choices.locator("input").first).to_be_checked()
            p.keyboard.press("ArrowRight")
            expect(choices.locator("input").nth(1)).to_be_checked()
            assert p.locator(".dialog-body").evaluate("e=>e.scrollWidth<=e.clientWidth")
            create(a, "아주긴이름의" * 8)
            for value in ["speak", "isolate", "pulse", "bridge", "songVoice", "leap", "recall", "song"]:
                t.locator("#cv-stage").select_option(value)
                expect(t.locator(".cv-focus")).not_to_contain_text("|")
                assert p.locator(".dialog-body").evaluate("e=>e.scrollWidth<=e.clientWidth")
            t.locator("#cv-stage").select_option("speak")
            t.locator(".cv-directions button").first.click()
            expect(t.locator(".jp-mic-notice")).to_be_visible(timeout=16000)
            assert not a.takes()


if __name__ == "__main__":
    practice()
    offline()
    layouts()
    print("CV targets, reference, speech, melody, unaided transfer, song, review, offline and layouts passed")
