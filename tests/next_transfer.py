"""Independent app paths between songs. Uses local browser DB, no real files."""
from next_driver import demo, expect
from next_lessons import local
from next_review import seed
from next_plan import wait_record

def alternating():
    with demo() as a:
        t,p=a.tool,a.p
        a.practice(1)
        first=a.takes()[0]
        a.open("N018")
        t.get_by_label("한 가지 목표").fill('A-task')
        a.button("+ A").click()
        a.open("JP")
        a.button("다른 곡 고르기").click()
        t.locator(".jp-songs select").select_option("2")
        a.button("이 소절로 시작").click()
        wait_record(a,"● 소절 녹음","다시 부르기")
        a.open("N018")
        t.get_by_label("한 가지 목표").fill("B-task")
        a.button("+ B").click()
        for i in range(3):
            a.button("곡과 조건 불러오기").click()
            expect(t).to_contain_text("교대 녹음")
            if i==2:
                expect(t).to_contain_text("다시 A · 가이드 없이")
                a.shot('alternation-return')
            wait_record(a,"● 교대 녹음","묶음 마치기" if i==2 else "곡과 조건 불러오기")
        results=[e for e in local(p)['entries'] if e['tool']=='N018' and e['tag']!='task'][::-1]
        assert len(results)==3 and results[-1]['tag']=='↩'
        recordings={row['id']:row for row in a.takes()}
        takes=[recordings[e["take"]] for e in results]
        assert takes[0]['source']==first['source']==takes[-1]['source']!=takes[1]['source']
        for key in ('key','tempo','backing','bpm'):
            assert takes[0]['cond'][key]==first['cond'][key]==takes[-1]['cond'][key],key
        assert takes[-1]['cond']['guide']==0
        a.button('묶음 마치기').click()
        expect(a.button("+ A")).to_be_visible()
        print("N018 alternate two songs A-B-A with original key/tempo/accompaniment and distinct final unaided take OK",flush=True)

def queue():
    with demo() as a:
        p,t=a.p,a.tool
        seed(a)
        a.open("B03")
        a.button('복습 예약').click()
        p.evaluate("""async()=>{
          const key='stvorhy-coach-v1/내 연습',b=JSON.parse(localStorage[key]),card=b.entries[0]
          b.entries=Array.from({length:15},(_,i)=>({...card,id:crypto.randomUUID(),text:'phrase-'+String(i+1).padStart(2,'0'),due:Date.now()-86400000}))
          localStorage[key]=JSON.stringify(b)
          const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
          const tx=db.transaction(['index'],'readwrite'),s=tx.objectStore('index'),id='four-notes-5'
          const q=s.get(id)
          q.onsuccess=()=>{const row=q.result;row.observation.assessment.signed=-80;s.put(row,id)}
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject});db.close()
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.open("N019")
        expect(t.locator('.next-match')).to_have_count(3)
        expect(t.locator('.tool-line')).to_have_count(12)
        t.locator('.tool-line').filter(has_text="phrase-15").get_by_role('button').filter(has_text="고정").click()
        expect(t.locator('.next-match').first).to_contain_text("phrase-15")
        a.shot("pinned")
        assert len([e for e in local(p)['entries'] if e["tool"]=="B03" and not e.get("done")])==15
        p.keyboard.press("Escape")
        a.button("레슨 기록").click()
        p.locator("article.record").first.get_by_role('button',name='열기',exact=True).click()
        expect(p.locator('article.record')).to_have_count(0)
        a.open("N020")
        assert "80 ct" not in t.inner_text()
        a.field("확신 %",92)
        a.button("높음").click()
        expect(t).to_contain_text("-80 ct")
        expect(t).to_contain_text("92%")
        a.button("방향을 다르게 들은 소리").click()
        a.button('▶ X').click()
        a.button("낮음").click()
        expect(t).to_contain_text("✓ -80 ct")
        print("N019, N020 selection and pin do not mark 15 due items complete. Hidden pitch, confidence and error-only quiz OK",flush=True)

def methods():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice(1)
        a.open("N022")
        wait_record(a,"● 느리게 부르기","원곡 무가이드 확인",25000)
        assert min(x['cond']['tempo'] for x in a.takes())==.8
        wait_record(a,"● 원곡 무가이드 확인","독립 시도 1")
        expect(t).to_contain_text("다른 날 대기")
        a.button("▶ 당일").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        solo=[row["cond"] for row in a.takes() if row['cond']['guide']==0]
        assert len(solo)==1 and solo[0]['tempo']==1
        a.shot("method-retest")
        print("N022 slower drill, original unaided tempo, no later-day outcome and same-day replay OK",flush=True)

if __name__=='__main__':
    queue()
    alternating()
    methods()
