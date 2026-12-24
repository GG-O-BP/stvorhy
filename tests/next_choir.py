"""Independent piano example, level selection and cue capture on the original studio clock."""
from next_driver import demo,expect
with demo() as a:
    p,t=a.p,a.tool
    a.open("N105")
    a.button("두 성부 예시 열기").click()
    a.button("30%").click()
    a.textbutton("● 함께 부르기").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(t).to_contain_text("이탈 후보",timeout=15000)
    assert a.takes()[0]["cond"]["guide"]==.3
    t.get_by_label("녹음에 반주 소리").check()
    expect(t).to_contain_text("단계를 유지합니다")
    expect(a.button("30%")).to_have_attribute("aria-pressed","true")
    first=a.takes()[0]["id"]
    a.open("N105")
    expect(t.get_by_label('녹음에 반주 소리가')).to_be_checked()
    expect(t).to_contain_text("단계를 유지합니다")
    a.open("N106")
    t.get_by_label("상대의 끝말·음").select_option("0")
    expect(t).to_contain_text("쉼 0.50 s")
    t.get_by_label("상대 음소거").check()
    a.shot("choir")
    p.evaluate("""()=>{
         window.buffers=[]
         const start=AudioBufferSourceNode.prototype.start
         AudioBufferSourceNode.prototype.start=function(when,...args){
            buffers.push({when,length:this.buffer.duration})
            return start.call(this,when,...args)
         }
    }""")
    a.textbutton("신호 듣고 진입").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(t).to_contain_text("내 진입",timeout=15000)
    assert any(x["cond"]["guide"]==x["cond"]["backing"]==0 and x["cond"]["range"][0]==1 for x in a.takes()),a.takes()
    audio=p.evaluate("buffers")
    cue=next(x for x in audio if .595<x['length']<.597)
    assert any(abs(x['when']-cue['when']-.6)<.0001 and x['length']>=3 for x in audio),audio
    t.get_by_label("내 진입음",exact=True).select_option('2')
    expect(a.textbutton("내 진입")).not_to_be_visible()
    t.get_by_label("연습할 성부").select_option("1")
    expect(t.get_by_label("상대 성부")).to_have_value("0")
    expect(t.get_by_label("연습할 성부")).to_have_value("1")
    assert len(a.takes())==2 and first in [v['id'] for v in a.takes()]
    a.shot("choir-swap")
    print("N105 N106 Choral levels and monitor-only cue OK")

import json
with demo(640,860) as a:
    p,t=a.p,a.tool
    a.open("N105")
    a.button("두 성부 예시 열기").click()
    a.open("N108")
    t.get_by_label("수정할 성부").select_option("1")
    t.get_by_label("내 메모 · 공유 제외").fill("PRIVATE")
    a.button("새 판본 저장").click()
    t.get_by_label("수정할 성부").select_option("0")
    t.get_by_label("지휘자 표시로 작성").check()
    for i in range(2):
        t.get_by_label("지휘자 수정",exact=True).fill("legato"+str(i))
        a.button("새 판본 저장").click()
    t.get_by_label("보낼 지휘자 수정").check()
    with p.expect_download() as out:a.textbutton("이 수정만").click()
    expect(t.get_by_label("보낼 지휘자 수정")).not_to_be_checked()
    assert out.value.suggested_filename.endswith('-n1-mark-v2.json')
    data=out.value.path().read_bytes()
    assert not any(x in data for x in (b"PRIVATE",b"legato0"))
    r=json.loads(data)
    assert r["part"]==0 and r["rev"]==2
    import uuid
    r.update({"id":str(uuid.uuid4()),"value":"staccato","rev":3})
    t.locator('input[accept=".json"]').set_input_files({"name":"edit.json","mimeType":"application/json","buffer":json.dumps(r).encode()})
    a.button("이 성부에만 보관").click()
    expect(t).to_contain_text("v3 · staccato")
    expect(t).to_contain_text("v2 · legato1")
    t.get_by_label("수정할 성부").select_option("1")
    expect(t).to_contain_text("PRIVATE")
    expect(t).not_to_contain_text("staccato")
    t.get_by_label("수정할 성부").select_option("0")
    a.button("최신 지휘자 표시로 연습").click()
    expect(t).not_to_be_visible()
    expect(p.locator('.studio')).not_to_contain_text("PRIVATE")
    print("N108 Part-only revision preserves previous editions and other-part personal notes")
