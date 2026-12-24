"""Deadlines and short practice sessions with a synthetic microphone. No teacher data."""
from next_driver import demo,expect
from next_lessons import local
from next_review import seed

def wait_record(a, name, end, ms=19000):
    a.textbutton(name).click()
    expect(a.p.locator(".record-btn.recording")).to_be_visible(timeout=ms)
    expect(a.tool).to_contain_text(end,timeout=ms)

def planning():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N013")
        expect(t).to_contain_text("6회")
        expect(t.locator("summary").filter(has_text="모의 공연")).to_have_count(1)
        a.button("이 곡에 달력 저장").click()
        expect(a.button("달력 저장됨")).to_be_disabled()
        a.shot("calendar")
        a.open("N014")
        a.button("10 min").click()
        a.button("시간 재기").click()
        p.wait_for_timeout(1300)
        timer=t.get_by_role('timer')
        assert timer.inner_text().startswith("09:")
        a.button("시간 일시 정지").click()
        reading=timer.inner_text()
        t.locator('[data-step=warm]').get_by_text('완료',exact=False).click()
        p.wait_for_timeout(1100)
        expect(timer).to_have_text(reading)
        a.button("4 min").click()
        expect(timer).to_have_text("04:00")
        expect(t.locator('[data-step=warm]')).to_have_count(0)
        expect(t.locator('[data-step=fix]')).to_be_visible()
        a.shot('adjusted-session')
        a.button('시간 계속 재기').click()
        a.open("N013")
        expect(a.button("달력 저장됨")).to_be_visible()
        a.open('N014')
        before=a.takes()
        t.locator('[data-step=return]').get_by_role("button").filter(has_text="●").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        # Moving just the wall clock past zero must leave audio on its own clock.
        p.evaluate("()=>{let now=Date.now.bind(Date);Date.now=()=>now()+300000}")
        p.wait_for_timeout(800)
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t).to_contain_text("시간을 늘리거나",timeout=17000)
        expect(t).to_contain_text("원곡으로 녹음")
        assert len(a.takes())==len(before)+1
        assert a.takes()[0]['cond']['range'][1]>5.5
        a.button("이번 연습 마치기").click()
        expect(a.button('시간 재기')).to_be_visible()
        a.open("N015")
        expect(t.locator('.tool-line').first).to_contain_text("도움받음")
        a.open("N017")
        wait_record(a,'● 첫 음만','첫 음만 · 1')
        wait_record(a,'● 도움 없이','도움 없이 · 1')
        cond=[x['cond'] for x in a.takes()]
        assert any(x.get('aid')=='첫 음만' and x['guide']==0 for x in cond)
        assert any(x['guide']>0 for x in cond)
        assert any(x['guide']==0 and not x.get('aid') for x in cond)
        a.shot('independence')
        print("N013, N014, N015, N017 calendar saved, pause and shorter budget, uninterrupted past zero, help/first/solo OK",flush=True)

def correction():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice(1)
        a.open('N016')
        t.get_by_label("교정할 음").select_option(index=1)
        a.button("이 시도를 시작점으로").click()
        wait_record(a,"● 교정 음형","처음 조건으로 복귀")
        a.button("처음 조건으로 복귀").click()
        wait_record(a,"● 원곡 재시도","전후 비교")
        a.button("전후 비교").click()
        expect(t.get_by_role('status')).to_be_visible()
        a.button("묶음 마치기").click()
        t.locator("summary").filter(has_text="마친 교정 묶음").click()
        t.locator("details[open] button").last.click()
        expect(a.button("현재 연습으로")).to_be_visible()
        assert t.get_by_role('button').filter(has_text="▶").count()>=3
        a.button("현재 연습으로").click()
        a.open("N021")
        t.get_by_label("다음 한 가지").fill("next-check")
        a.button("여기 저장").click()
        expect(t).to_contain_text("next-check")
        first=a.takes()
        p.add_init_script("""(()=>{window.captures=0;const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia=(...args)=>{window.captures++;return native(...args)}})()""")
        p.reload()
        p.locator('.studio').wait_for()
        a.open("N021")
        row=t.locator(".next-match").filter(has_text="next-check")
        row.get_by_role("button").filter(has_text="▶").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        row.get_by_text("이어서 열기").click()
        expect(t).to_have_attribute('data-tool','N021')
        expect(row.get_by_text("이어서 열기")).to_have_count(0)
        assert p.evaluate("window.captures")==0,p.evaluate('window.captures')
        assert a.takes()==first
        a.shot("resumed")
        print("N016, N021 grouped history, restored song, pre-listen before reload + resume without camera or microphone OK",flush=True)

if __name__=='__main__':
    planning()
    correction()
