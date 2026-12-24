"""Separate profiles exchange one licensed guide cut and a single synthetic response."""
import io,json,zipfile
from next_driver import demo,expect,UI,url

with demo(640,870) as a:
    t,p=a.tool,a.p
    a.practice(1)
    a.open("N107")
    expect(a.textbutton("가이드와 빈 파트 저장")).to_be_disabled()
    t.get_by_label("이 가이드 구간의").check()
    a.field("구간 시작부터 기준 박",.4)
    expect(t.get_by_label("이 가이드 구간의")).not_to_be_checked()
    t.get_by_label("이 가이드 구간의").check()
    with p.expect_download() as out:a.textbutton("가이드와 빈 파트 저장").click()
    guide=a.folder/"request.zip"
    out.value.save_as(guide)
    with zipfile.ZipFile(guide) as z:
        assert set(z.namelist())=={"duet.json","guide.wav"}
        meta=json.loads(z.read("duet.json"))
        assert set(meta["ticket"])=={"id","rev","part","key","tempo","bpm","range","beat"}
    other=p.context.browser.new_context(locale="ko-KR",permissions=["microphone"],service_workers="block",viewport={"width":390,"height":844})
    q=other.new_page()
    q.on("pageerror",lambda e:a.errors.append(str(e)))
    q.on("request",lambda r:a.errors.append(r.url) if r.url.startswith("http") and not r.url.startswith(url) else None)
    q.set_default_timeout(8500)
    q.goto(url)
    b=UI(q,a.folder,a.errors)
    q.locator(".studio").wait_for()
    b.open("N107")
    def attach(t,path):
        t.locator('input[accept=".zip"]').set_input_files(path)
    attach(b.tool,guide)
    b.textbutton("빈 파트 녹음").click()
    expect(q.locator(".record-btn.recording")).to_be_visible()
    expect(b.tool).to_contain_text("내 답변 트랙 전달",timeout=16000)
    b.tool.get_by_label("내 답변 트랙 전달").check()
    for allow in (False,True):
        b.tool.get_by_label("이 편곡에서").set_checked(allow)
        with q.expect_download() as out:b.textbutton("답변만 저장").click()
        answer=a.folder/"answer.zip"
        out.value.save_as(answer)
        with zipfile.ZipFile(answer) as z:
            assert set(z.namelist())=={"duet.json","answer.wav"}
            assert json.loads(z.read("duet.json"))["mix"]==allow
        attach(t,answer)
        expect(t.get_by_label('기준 1 (s)')).to_have_value('0.4')
        if allow:
            a.field('답변 2 (s)',.41)
            expect(a.button("두 지점 맞춰 보기")).to_be_disabled()
            expect(t).to_contain_text("0.90~1.10")
            a.field('답변 2 (s)',float(t.get_by_label('기준 2 (s)').input_value())-.03)
            a.button("▶ 답변 1").click()
            expect(t.locator(".tool-stop")).to_be_visible()
        a.button("두 지점 맞춰 보기").click()
        expect(t).to_contain_text("내 성부 포함")
        if not allow:
            expect(t).to_contain_text("합본 공유를 허용하지")
            expect(a.button("↓ WAV")).to_have_count(0)
            t.get_by_label("받은 답변 포함").uncheck()
            expect(a.textbutton("선택한 조합")).to_be_visible()
            a.button("받은 파트 비우기").click()
        else:
            t.get_by_label("선택한 모든 사람").check()
            t.get_by_label("내 성부 포함").uncheck()
            expect(a.button("↓ WAV")).to_be_disabled()
            t.get_by_label("내 성부 포함").check()
            t.get_by_label("선택한 모든 사람").check()
            with p.expect_download() as out:a.button("↓ WAV").click()
            assert out.value.path().read_bytes().startswith(b"RIFF")
    with zipfile.ZipFile(answer) as z:
        change=json.loads(z.read("duet.json"))
        change["ticket"]["key"]+=1
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as wrong:
            wrong.writestr("duet.json",json.dumps(change))
            wrong.writestr("answer.wav",z.read("answer.wav"))
    attach(t,{"name":"changed.zip","mimeType":"application/zip","buffer":buf.getvalue()})
    expect(t).to_contain_text("일치하지 않아")
    expect(a.button("두 지점 맞춰 보기")).to_have_count(0)
    other.close()
    print("N107 Two independent users, source-isolated reply and withheld mix consent OK")
