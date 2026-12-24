import zipfile,io,wave
from next_driver import demo,expect,signal
with demo() as a:
    p,t=a.p,a.tool
    a.practice()
    a.open("N101")
    a.field("구간 이름","B")
    a.button("+ 순서에 넣기").click()
    for _ in range(2):
        a.button("복제 1").click()
    a.button("순서 저장").click()
    with p.expect_download() as out:a.button("↓ ZIP").click()
    with zipfile.ZipFile(out.value.path()) as z:
        lrc=z.read("05-lyrics.lrc").decode().splitlines()
        assert len(lrc)==9 and lrc[0].split("]")[1]==lrc[3].split("]")[1]
        assert len(z.read("04-order.csv").decode().splitlines())==4
        with wave.open(io.BytesIO(z.read("01-focus.wav"))) as f:
            assert 17*44100<f.getnframes()<18*44100
    a.open("N102")
    f=a.folder/"new-bed.wav"
    signal(f,(164,),8)
    t.locator("input[type=file]").set_input_files(f)
    expect(a.button("직접 맞추기")).to_be_enabled(timeout=18000)
    a.field("새 전주 차이",1.5)
    a.button("직접 맞추기").click()
    a.button("겹치지 않는 가사").click()
    expect(t).to_contain_text("00:01.82")
    a.shot("migration")
    a.button("새 버전 저장하고 열기").click()
    expect(p.locator(".studio")).to_contain_text(f.name)
    a.button("곡으로 복귀").first.click()
    expect(p.locator(".studio")).not_to_contain_text(f.name)
    a.open("N102")
    t.locator("summary").filter(has_text="이전한 버전 열기").click()
    a.textbutton(f.name).click()
    expect(p.locator(".studio")).to_contain_text(f.name)
    assert not a.takes()
    print("Three choruses + save and restore migrated version OK")
