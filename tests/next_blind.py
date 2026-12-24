"""The hidden drawings and choices must not reveal the recording identity."""
import json
from next_driver import demo,expect
from next_lessons import local
from next_review import seed

def samples(a):
    p=a.p
    seed(a,interval=2)
    p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        for (const store of ['audio','index']){
          const table=tx.objectStore(store),q=table.get("four-notes-4")
          q.onsuccess=()=>{
            const v=q.result
            if(store==='index'){
              v.created-=1000
              v.alias="secret-alias"
              v.id="other"
            }else{
              v.student.samples.fill(0,2.2*44100,4.2*44100)
            }
            table.put(v,'other')
          }
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""")
    p.reload()
    p.locator(".studio").wait_for()
    a.button("레슨 기록").click()
    p.locator("article.record").first.get_by_role("button",name="열기",exact=True).click()
    expect(p.locator("article.record")).to_have_count(0)

def blind():
    with demo() as a:
        p,t=a.p,a.tool
        samples(a)
        def masked():
            dialog=p.locator("dialog")
            assert dialog.evaluate("d=>getComputedStyle(d, '::backdrop').backgroundColor==='rgb(16, 37, 39)'")
            content=dialog.aria_snapshot()
            assert "Four notes" not in content and "secret-alias" not in content and "75%" not in content,content
            assert not t.locator('canvas,svg.tool-trace').count()
        a.open("N083")
        a.field("시행 수",2)
        a.textbutton("가려 듣기 시작").click()
        for guess in ['모름','X = B']:
            expect(a.button("▶ X")).to_be_disabled()
            for k in 'BAX':
                sample=a.button('▶ '+k)
                sample.click()
                expect(sample).to_have_attribute("data-heard","true")
                masked()
            a.shot('hidden-abx')
            a.button(guess).click()
        t.get_by_label("선호",exact=True).select_option("≈")
        t.get_by_label("이유",exact=True).fill("consistent")
        a.button('저장하고 공개').click()
        expect(t).to_contain_text("두 소리가 동일합니다")
        expect(t).to_contain_text("모름 1")
        expect(t).to_contain_text("consistent")
        row=next(v for v in local(p)["entries"] if v["tool"]=="N083")
        assert row["values"][1:]==[1,1] and 'A=B' in row['text']
        assert row["take"]!=row["link"] and len(json.loads(row['data']))==2
        print("N083 no recording titles or scores, A+B required, unsure separate, identical PCM revealed OK",flush=True)
        a.open("N084")
        t.get_by_label("한 가지 기준").select_option("1")
        a.textbutton('가려 듣기 시작').click()
        for i in range(1,5):
            pick=t.get_by_label('전달력 '+str(i))
            expect(pick).to_be_disabled()
            a.button('▶ #'+str(i)).click()
            expect(pick).to_be_enabled()
            pick.select_option(str(i))
            masked()
        a.shot("multi-candidates")
        a.button("여기까지 저장하고 공개").click()
        expect(t.locator(".tool-line")).to_have_count(3)
        expect(t).to_contain_text("secret-alias")
        results=next(v for v in local(p)['entries'] if v["tool"]=="N084")
        data=json.loads(results['data'])
        dup=[x for x in data if x.get("consistency") is not None]
        assert results["tag"]=="전달력" and results["values"]==[3,3] and len(data)==3
        assert len(dup)==1 and 1<=dup[0]["consistency"]<=3
        print("N084 four presentations, three ratings and one consistency check OK",flush=True)

def sequence():
    with demo() as a:
        p,t=a.p,a.tool
        samples(a)
        a.open("N085")
        mora=t.get_by_label("모라 · !")
        expect(mora).to_have_value("1")
        prior=t.get_by_label("전 시도",exact=True)
        prior.select_option("other")
        listen=a.textbutton("± 1 ♩")
        expect(listen).to_be_visible()
        expect(t).to_contain_text("전 시도 · 빈칸 → 이번 → 가이드")
        t.get_by_label("순서",exact=True).select_option("3")
        a.field("간격 (초)",.37)
        a.textbutton("다음에도 이 순서").click()
        expect(t).to_contain_text("가이드 → 이번 → 전 시도 · 빈칸")
        listen.click()
        expect(t.locator(".tool-stop")).to_be_visible()
        a.shot("order-gap")
        a.textbutton("다음 모라").click()
        expect(t.locator(".tool-stop")).to_have_count(0)
        expect(t).not_to_contain_text("빈칸")
        expect(mora).to_have_value("2")
        expect(t).to_contain_text("가이드 → 이번 → 전 시도")
        a.open("N085")
        expect(t.get_by_label("간격 (초)")).to_have_value("0.37")
        expect(t.get_by_label("순서",exact=True)).to_have_value("3")
        print("N085 opens on problem mora, blank in silent slot, saved order and silence survive next and reopen OK",flush=True)

if __name__=="__main__":
    blind()
    sequence()
