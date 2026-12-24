"""Student consent, independent assessors, aggregate and excerpt export."""
import zipfile,io,wave
from next_driver import demo,expect
from next_lessons import assign,teacher,header,local

with demo(390,844) as a:
    p,t=a.p,a.tool
    assign(a)
    a.open("N117")
    t.get_by_label("평가할 항목").fill("모음 연결\n장음")
    a.textbutton("새 버전 저장").click()
    expect(a.button("+ 예시 등록")).to_be_disabled()
    t.get_by_label("이 구간의 평가 사용 동의 확인").check()
    a.button("+ 예시 등록").click()
    a.textbutton("가림 평가").click()
    for i,(v,w) in enumerate([(0,2),(1,4),(4,2)]):
        t.get_by_label("평가자 가명").fill("교사"+str(i))
        a.textbutton("순서를 섞어 듣기").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        expect(t.locator('.tool-stop')).not_to_contain_text('private')
        expect(t).not_to_contain_text('privateAlias')
        expect(t.get_by_label('평가할 녹음')).to_have_count(0)
        t.get_by_label("모음 연결",exact=True).select_option(str(v))
        t.get_by_label("장음",exact=True).select_option(str(w))
        a.field("소리 끝 (초)",1.2)
        t.get_by_label("선택 구간 판단 근거").fill('관찰'+str(i))
        a.button("평가 저장").click()
    a.textbutton("평가 종료").click()
    a.button("불일치와 합의").click()
    expect(t).to_contain_text('100% (1/1)')
    expect(t).to_contain_text('67% (2/3)')
    t.locator("summary").filter(has_text='모음 연결').click()
    expect(t).to_contain_text("모름 1")
    a.textbutton("▶ 교사1").click()
    expect(t.locator(".tool-stop")).to_be_visible()
    a.shot("votes")
    t.get_by_label("합의한 기준과 근거").fill("박자 기준")
    a.textbutton("합의 예시로 저장").click()
    t.locator("summary").filter(has_text="새 평가표 만들기").click()
    t.get_by_label("평가할 항목").fill("새 기준")
    a.textbutton("새 버전 저장").click()
    expect(a.textbutton("가림 평가")).to_be_disabled()
    t.get_by_label("평가표 버전").select_option(index=1)
    a.button("불일치와 합의").click()
    expect(t).to_contain_text("v1 · 박자 기준")
    print("N117 independent raters, masked identity, pair denominators, consensual sample and new rubric OK",flush=True)
    a.open("N121")
    t.get_by_label("기법",exact=True).fill("장음")
    t.get_by_label("학기 목표",exact=True).fill("발음")
    a.textbutton("이 목표로 모으기").click()
    for tag in ["first","latest","new","unattempted"]:
        t.get_by_label("대표 구절의 역할").select_option(tag)
        if tag=="new":
            expect(a.textbutton("대표 구절로 저장")).to_be_disabled()
            t.get_by_label("이 곡을 처음 보며").check()
        t.get_by_label("학생의 선택 이유",exact=True).fill("local-only-"+tag)
        if tag!="unattempted":
            a.field("소리 끝 (초)",1.1)
            a.textbutton("대표 구절로 저장").click()
        else:a.button("+ 미시도").click()
    expect(t).to_contain_text("아직 시도하지 않음")
    expect(a.textbutton("portfolio.zip")).to_be_disabled()
    for i in [0,1]:t.get_by_label("이 소절 내보내기에 동의").nth(i).check()
    for i in [0,1]:t.get_by_label("이번 파일에 포함").nth(i).check()
    t.get_by_label("이 소절 내보내기에 동의").first.uncheck()
    with p.expect_download() as dl:a.button("↓ portfolio.zip · 1").click()
    with zipfile.ZipFile(dl.value.path()) as z:
        assert set(z.namelist())=={'portfolio.csv','take-1.wav'}
        with wave.open(io.BytesIO(z.read("take-1.wav"))) as f:assert f.getnframes()==48510
        summary=z.read("portfolio.csv").decode()
        assert "최근" in summary and "privateAlias" not in summary and "local-only" not in summary
    teacher(a,True)
    a.open("N121")
    t.get_by_label("이 소절의 근거").first.fill("privateNote")
    a.button("+ 교사 근거").first.click()
    expect(t).to_contain_text('교사 근거 · privateNote')
    p.get_by_title("닫기",exact=True).click()
    a.button("과제·레슨").click()
    p.locator('dialog summary').filter(has_text="과제 관리").first.click()
    a.button("과제 삭제 · 녹음 유지").click()
    p.get_by_title("닫기",exact=True).click()
    a.open("N121")
    expect(t).to_contain_text("과제 또는 녹음이 없어")
    expect(t.get_by_label("이번 파일에 포함")).to_have_count(0)
    expect(a.textbutton("portfolio.zip")).to_be_disabled()
    print("N121 learner selection, unknown song, not attempted, teacher annotations, revoked and deleted files excluded OK",flush=True)

with demo(640,870) as a:
    p,t=a.p,a.tool
    assign(a,5)
    teacher(a,True)
    a.open("K08")
    for i in range(4):t.get_by_label("private-student-"+str(i)).check()
    a.textbutton("공통 구간에서 보충").click()
    expect(t).not_to_contain_text("n=")
    expect(t).not_to_contain_text("private-student")
    a.textbutton('반별 집계에서 동의 관리').click()
    t.get_by_label('private-student-4').check()
    a.textbutton('공통 구간에서 보충').click()
    expect(t).to_contain_text("n=5")
    expect(t).not_to_contain_text('private-student')
    t.get_by_label('보충 연습',exact=True).select_option('1')
    a.shot('followup')
    t.get_by_label('구간과 개별 파일 번호 확인').check()
    with p.expect_download() as dl:a.textbutton('follow-up.zip').click()
    with zipfile.ZipFile(dl.value.path()) as z:
        assert len(z.namelist())==5
        for i,name in enumerate(z.namelist()):
            raw=z.read(name)
            h=header(raw)
            assert not h['entries'] and len(h['book']['tasks'])==1
            assert not h['book']['privateNote']
            assert b'private' not in raw.replace(b'"privateNote":""',b'') and b'rhythm' not in raw
            task=h['book']['tasks'][0]
            assert task['key']==i and task['initialKey']==0 and '모라' in task['goal']
            assert task['excerpt']['start']==.2 and task['excerpt']['end']<=2.21
            assert task['range']==[0,2]
    assert len(local(p)['tasks'])==10
    print("K08/N119 fewer than five hidden, consent, common timing, five separate keyed assignment files with no student details OK")
