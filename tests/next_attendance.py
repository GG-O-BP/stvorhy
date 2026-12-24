"""Attendance is local and independent of individual, part-only handouts."""
import json
import zipfile
from next_driver import demo,expect
from next_lessons import header,local
with demo(640,844) as a:
    p,t=a.p,a.tool
    a.open("N105")
    a.button("두 성부 예시 열기").click()
    a.open("N139")
    a.field("리허설 이름","private-class")
    a.textbutton("리허설 추가").click()
    def music(i):
        t.get_by_label("악보 성부").select_option(str(i))
        a.field("배포용 곡 이름","music-"+str(i))
        a.field("첫 마디",i+1)
        a.field("마지막 마디",i+1)
        expect(t.get_by_label("선택한 마디만 건반으로 만들기")).to_be_checked()
        a.field("파트 연습 지시","point-"+str(i))
        a.textbutton("이 파트 자료 추가").click()
        expect(t.get_by_label("파트 연습 지시")).to_have_value("")
    for i in (0,1):music(i)
    by_part={x["author"]:x["range"] for x in local(p)["entries"] if x["tag"]=="music"}
    assert abs(by_part["A"][1]-by_part["B"][0])<.001 and by_part["B"][1]-by_part["B"][0]<=2.001,by_part
    t.get_by_label("선택한 마디만 건반으로 만들기").uncheck()
    a.field('마지막 마디',4)
    expect(t).to_contain_text("마디 번호는 안내용")
    t.get_by_label("선택한 마디만 건반으로 만들기").check()
    for i,part in enumerate(["A","B"]):
        a.field("단원 가명","private-member-"+str(i))
        a.field("담당 파트",part)
        a.textbutton("단원 추가").click()
        t.locator("[data-member]").first.locator("select").select_option(str(i+1))
    expect(t.locator("[data-handout]")).to_contain_text("point-1")
    expect(t.locator("[data-handout]")).not_to_contain_text("point-0")
    a.shot("attendance-by-part")
    a.textbutton("파트 건반 듣기").click()
    expect(t.locator('.tool-stop')).to_be_visible()
    t.locator(".tool-stop").click()
    expect(a.textbutton("보충 자료 ZIP")).to_be_disabled()
    t.get_by_label("이 파트 구성 확인").check()
    assert not local(p)["tasks"]
    with p.expect_download() as dl:a.textbutton("보충 자료 ZIP").click()
    with zipfile.ZipFile(dl.value.path()) as z:
        assert sorted(z.namelist())==["part-1.stv","practice.csv"]
        index=z.read("practice.csv").decode("utf-8-sig")
        assert '"music-1","B",2,2,"point-1"' in index,index
        raw=z.read("part-1.stv")
        h=header(raw)
        assert not h["entries"] and not h["book"].get("entries")
        assert len(h["book"]["tasks"])==1
        task=h["book"]["tasks"][0]
        assert task['range'][1]<2.6,task
        assert task["part"]=="B" and task["goal"]=="point-1" and not task.get('submission')
        assert h['book'].get('privateNote', '')=='' and not h['book'].get('comments')
        for value in ('private-member','private-class','point-0','music-0','attendance'):
            assert value.encode() not in raw and value not in index,value
    t.get_by_text("출석만 별도 파일로",exact=True).click()
    expect(a.button("CSV ↓")).to_be_disabled()
    t.get_by_label("이 단원 본인의 출석만 포함").check()
    with p.expect_download() as dl:a.button("CSV ↓").click()
    own=dl.value.path().read_text()
    assert "private-member-1" in own and "private-member-0" not in own and "불참" in own,own
    t.locator('[data-member]').last.get_by_role('button',name='보충 자료 보기').click()
    expect(t.get_by_label("이 단원 본인의 출석만 포함")).not_to_be_checked()
    expect(a.textbutton("보충 자료 ZIP")).to_be_disabled()
    assert not local(p)["tasks"]
    t.get_by_text('리허설 만들기',exact=True).click()
    a.field("리허설 이름","second rehearsal")
    a.textbutton("리허설 추가").click()
    expect(t.locator("[data-member]")).to_have_count(0)
    a.open("N139")
    t.get_by_label("리허설 선택").select_option(index=1)
    expect(t.locator("[data-member]")).to_have_count(2)
    assert not a.takes()
    print("N139 private attendance, partial handout, separate one-person attendance export, no submission side effects OK",flush=True)
