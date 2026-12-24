"""Keep file identity hidden, keep cut sources, exercise sample-locked layers."""
import wave
from next_driver import demo,expect

with demo(811,850) as a:
    p,tool=a.p,a.tool
    a.practice(3)
    assert len(a.takes())==3
    a.open("N083")
    a.field("시행 수",2)
    a.textbutton("가려 듣기 시작").click()
    for choice in ("X = A","모름"):
        expect(a.button("▶ X")).to_be_disabled()
        for key in "ABX":
            entry=a.button("▶ "+key)
            entry.click()
            expect(entry).to_have_attribute("data-heard","true")
        assert not tool.locator("svg.tool-trace").count()
        assert "スキスキ" not in p.locator("dialog").inner_text()
        a.button(choice).click()
    tool.get_by_label("선호",exact=True).select_option("A")
    tool.get_by_label("이유",exact=True).fill("밝기")
    a.button("저장하고 공개").click()
    expect(tool).to_contain_text("밝기")
    a.open("N084")
    a.textbutton("가려 듣기 시작").click()
    a.button("▶ #1").click()
    tool.get_by_label("음색 1").select_option("4")
    a.button("여기까지 저장하고 공개").click()
    expect(tool).to_contain_text("미평가")
    a.open("N086")
    a.textbutton("시도 1 넣기").click()
    with p.expect_download() as out:
        a.textbutton("조합 출처표").click()
    assert b"take_time" in out.value.path().read_bytes()
    a.open("N091")
    with p.expect_download() as out:
        a.button("↓ WAV").click()
    with wave.open(str(out.value.path())) as f:
        assert f.getnframes()>44100
    a.open("N092")
    a.field("BPM",120)
    a.field("한 마디 박 수",2)
    for title in ("베이스","리듬"):
        tool.get_by_label("다음 층").select_option(label=title)
        a.textbutton("다음 마디에 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(a.textbutton("▶ "+title+" #")).to_be_visible(timeout=16000)
    assert len(a.takes())==5
    a.shot("loop-active")
    with p.expect_download() as out:
        a.button("↓ WAV").click()
    with wave.open(str(out.value.path())) as f:
        assert f.getnframes()==44100
    a.button("마지막 층만 취소").click()
    expect(a.textbutton("▶ 베이스 #")).to_be_visible()
    expect(a.textbutton("▶ 리듬 #")).not_to_be_visible()
    assert len(a.takes())==5
    a.button("취소한 층 복원").click()
    expect(a.textbutton("▶ 리듬 #")).to_be_visible()
    print("Blind comparisons, comp, export, 2 loop layers and undo OK")
