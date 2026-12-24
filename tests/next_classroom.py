"""Projection, one-screen fallback and opt-in group turns on a synthetic guide."""
from next_driver import demo, expect
from next_lessons import local

def projection():
    with demo(1060,780) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N137")
        a.field("가이드 속도",85)
        a.field("시작 대기",.5)
        t.get_by_label("학생에게 전할 목표").fill("private goal")
        with p.expect_popup() as event:a.button("학생 창 연결").click()
        win=event.value
        win.on("pageerror",lambda e:a.errors.append(str(e)))
        line=win.locator(".student-line")
        expect(line).to_be_empty()
        a.button("학생 창에 표시").click()
        expect(line).not_to_be_empty()
        first=line.inner_text()
        assert first and win.evaluate("!window.opener")
        assert win.locator("body").inner_text().strip()==first
        assert not win.locator("button,input,script,video,audio,a,iframe").count()
        a.button("다음 순서").click()
        expect(line).not_to_have_text(first)
        a.button("▶ 가이드 시작").click()
        expect(t.locator(".tool-stop")).to_contain_text("학생용 가이드")
        t.get_by_label("이 목표도 공개").check()
        expect(line).to_be_empty()
        a.button("학생 창에 표시").click()
        expect(win.locator("body")).to_contain_text("private goal")
        a.shot('projector-teacher')
        if __import__('os').getenv('STVORHY_SHOTS'):
            win.screenshot(path=__import__('os').getenv('STVORHY_SHOTS')+"/projector-student.png")
        p.evaluate("""()=>{let el=document.createElement('input');el.type='file';document.body.append(el);el.addEventListener("click",e=>e.preventDefault());el.click();el.remove()}""")
        expect(line).to_be_empty()
        expect(win.locator(".student-target")).to_be_empty()
        a.button("학생 창에 표시").click()
        with win.expect_event("close"):a.button('수업 종료').click()
        assert not a.takes()
        with p.expect_popup() as other:a.button("학생 창 연결").click()
        win=other.value
        a.button("학생 창에 표시").click()
        with win.expect_event("close"):p.get_by_title("닫기",exact=True).click()
        p.get_by_title("수강생 관리").click()
        p.get_by_label('수강생 이름').fill("next-student")
        a.button("추가").click()
        assert p.evaluate("JSON.parse(localStorage['studio-v1']).profile")=="next-student"
        assert win.is_closed()
        print("N137 allowlisted second screen blanked on file chooser and closed before profile changes, guide delay/speed OK",flush=True)
    with demo() as a:
        p,t=a.p,a.tool
        p.evaluate("()=>{window.open=()=>null}")
        a.practice()
        a.open("N137")
        a.button("학생 창 연결").click()
        expect(t).to_contain_text("한 화면으로 진행")
        a.button("한 화면으로 수업").click()
        screen=t.locator(".student-view")
        expect(screen).to_be_visible()
        assert screen.evaluate("el=>el.getBoundingClientRect().width")>=389
        old=screen.locator(".student-line").inner_text()
        screen.get_by_role("button",name="다음 순서").click()
        expect(screen.locator(".student-line")).not_to_have_text(old)
        a.shot("projector-single")
        screen.get_by_role("button",name="■ 교사 화면").click()
        expect(screen).not_to_be_visible()
        a.button("한 화면으로 수업").click()
        expect(screen).to_be_visible()
        p.keyboard.press("Escape")
        expect(screen).not_to_be_visible()
        expect(t).to_be_visible()
        assert not a.takes()
        print("N137 blocked popup, full screen fallback and return OK",flush=True)

def turns():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open('N138')
        t.get_by_text('역할과 가사·순서 편집',exact=True).click()
        a.field("담당 끝 (초)",2.4)
        t.get_by_label("공개 역할").fill("part-A")
        a.textbutton("뒤로").click()
        a.textbutton("앞으로").click()
        expect(t).to_contain_text("공동 구간")
        a.button("한 화면에 차례 표시").click()
        screen=t.locator('.student-view')
        expect(screen).to_be_visible()
        expect(screen.locator(".student-target")).to_have_text("part-A")
        assert "개인" not in screen.inner_text()
        screen.get_by_role('button',name="다음 차례").click()
        expect(screen.locator(".student-target")).to_have_text('B')
        screen.get_by_role('button',name="■ 교사 화면").click()
        assert not a.takes()
        a.textbutton("이전 차례").click()
        t.get_by_text("이번 차례만 개인 녹음",exact=True).click()
        rec=a.textbutton("혼자 부르는 구간 녹음")
        expect(rec).to_be_disabled()
        t.get_by_label("이번 담당자가 녹음을 선택함").check()
        a.shot("turn-consent")
        rec.click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t).to_have_attribute("data-tool","N138",timeout=14000)
        t.get_by_text("이번 차례만 개인 녹음",exact=True).click()
        expect(t.get_by_label("이번 담당자가 녹음을 선택함")).not_to_be_checked()
        first=a.takes()
        assert len(first)==1 and first[0]['cond']['part']=='part-A', first
        assert first[0]['cond']['range'][1]<2.39,first
        assert not local(p)['tasks']
        a.textbutton("그룹 연습 마치기").click()
        assert a.takes()==first
        print("N138 reordering, first prompt only, overlap excluded, one take with consent reset, no grade book OK",flush=True)
if __name__=="__main__":
    projection()
    turns()
