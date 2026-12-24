"""A timeout must stop the take at the held position and leave a reusable plan."""
from next_driver import demo,expect
from next_editing import audio,original
from next_research import select

with demo() as a:
    p,t=a.p,a.tool
    audio(a)
    src=original(p)
    a.open("N100")
    select(a,0,3.9)
    a.field("최대 대기",1)
    t.get_by_label("반주·가이드 음소거").check()
    a.textbutton("+ 늘임표").click()
    a.field("기다릴 위치",2.2)
    t.get_by_label("기호",exact=True).select_option("2")
    a.textbutton("+ 반복 갈림길").click()
    t.get_by_label("KeyF 전용").last.uncheck()
    a.textbutton("+ 숨표 ·").click()
    expect(t.get_by_label("KeyF 전용")).to_have_count(2)
    expect(t.get_by_label("KeyF 전용").last).not_to_be_checked()
    a.textbutton("재진입 연습 녹음").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(a.button('이어가기')).to_be_visible(timeout=17000)
    expect(p.locator(".record-btn.recording")).to_have_count(0,timeout=10000)
    target=p.get_by_label("대기 위치로 이동")
    expect(target).to_be_visible(timeout=12000)
    expect(target.locator('option')).to_have_count(2)
    expect(target.locator('option').last).to_contain_text('늘임표')
    take=next(x for x in a.takes() if x["cond"]["freeTime"])
    plan=p.evaluate("""async id=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const q=db.transaction('audio').objectStore('audio').get(id)
        const value=await new Promise(r=>q.onsuccess=()=>r(q.result))
        db.close()
        const f=value.follow
        return {end:f.positions.at(-1),waits:f.waits,silent:f.silent}
    }""",take['id'])
    assert plan['silent'] and len(plan['waits'])==1 and plan['waits'][0]['manual'] and plan['waits'][0]['exit']=='limit' and abs(plan['end']-.2)<.03,plan
    assert original(p)==src
    a.shot('timed-out')
    p.keyboard.press("Escape")
    a.button("곡으로 복귀").first.click()
    a.open("N100")
    a.textbutton("이 구간의 이전 대기 설정").click()
    expect(t.get_by_label("KeyF 전용")).to_have_count(2)
    expect(t.get_by_label("KeyF 전용").first).to_be_checked()
    expect(t.get_by_label("KeyF 전용").last).not_to_be_checked()
    expect(t.get_by_label("최대 대기")).to_have_value('1')
    expect(t.get_by_label("반주·가이드 음소거")).to_be_checked()
    expect(t.locator('.tool-line').filter(has_text="반복 갈림길")).to_have_count(1)
    print("N100 manual timeout stops at first hold, label in review, restore per-point plan OK",flush=True)
