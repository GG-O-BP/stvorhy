"""Local warm-ups, self assessment and breath plans use synthetic devices and fixtures."""
from next_driver import demo, expect
from next_lessons import local
from next_plan import wait_record
from next_review import seed

def entries(a,id):
    return [e for e in local(a.p).get("entries",[]) if e["tool"]==id]

def tools():
    with demo(360,820) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N053")
        expect(a.textbutton("● 허밍")).to_be_enabled()
        t.get_by_label("도구",exact=True).select_option("tube")
        t.get_by_label("도구 이름").fill("tube 1")
        a.field("구경",4.5)
        a.field("길이 cm",14)
        t.get_by_label("조절 위치").fill("B")
        t.get_by_label("물 사용").check()
        a.button("설정만 저장").click()
        t.get_by_label("도구",exact=True).select_option("mask")
        expect(t.get_by_label("도구 이름")).to_have_value("")
        t.get_by_label("도구 이름").fill("mask 2")
        a.button("설정만 저장").click()
        t.get_by_label("도구",exact=True).select_option("tube")
        expect(t.get_by_label("도구 이름")).to_have_value("tube 1")
        expect(t.get_by_label("물 사용")).to_be_checked()
        a.textbutton("기포와 감쇠 마스크 →").click()
        expect(t).to_contain_text("tube 1 · Ø 4.5 mm · 14 cm · B · H₂O")
        assert [e["tag"] for e in entries(a,"N053")]==["tube","mask","tube"]
        a.field("타이머 (초)",1)
        a.textbutton("타이머만").click()
        expect(t.locator(".tool-line")).to_have_count(1)
        assert entries(a,"N054")[0]["text"].startswith("tube 1")
        assert not a.takes()
        print("N053 setup by tool, transfer and N054 timer without recording OK",flush=True)
        t.get_by_label("기록 방식").select_option("observe")
        wait_record(a,"평가 없이 기록","기포와 감쇠")
        assert a.takes()[0]["cond"]["intent"]=="무성" and a.takes()[0]["match"] is None
        expect(t).to_contain_text("워밍업 전후 같은 소절")
        assert entries(a,"N054")[0]["author"]=="observe"
        a.shot("unscored-setup")
        print("N054 observation unscored, return and recheck after removal OK",flush=True)

def pair():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N055")
        a.field("마이크 거리",15)
        for mismatch in [False,True]:
            wait_record(a,"준비 전","준비 후")
            expect(t.get_by_label("마이크 거리")).to_have_value("15")
            if mismatch:
                a.field("마이크 거리",25)
            wait_record(a,"준비 후","먼저 체감")
            t.get_by_label("먼저 체감").fill("comfortable")
            a.button("기록하고 가려 듣기").click()
            expect(a.button("▶ A")).to_be_visible()
            if mismatch:
                expect(t).to_contain_text("다시 비교")
                expect(a.button("♡ A")).to_have_count(0)
                a.shot("changed-mic")
            else:
                for letter in ["A","B"]:
                    expect(a.button("♡ A")).to_be_disabled()
                    a.button("▶ "+letter).click()
                    expect(t.locator(".tool-stop")).to_be_visible()
                a.button("♡ A").click()
                expect(a.button("♡ A")).to_have_count(0)
                expect(t).to_contain_text("comfortable")
                assert [e["tag"] for e in entries(a,"N055")][:4]==["♡","feel","after","before"]
                a.button("새 비교 시작").click()
        print("N055 before/after, feel before blind playback, one vote and changed distance hold OK",flush=True)

def reflect():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N055")
        a.field("마이크 거리",16)
        wait_record(a,"준비 전","준비 후")
        first=a.takes()[0]
        a.textbutton("오늘 곡으로 몸풀기").click()
        expect(t).to_have_attribute("data-tool","N056")
        a.field("낮은 음",57)
        a.field("높은 음",58)
        expect(a.textbutton("이 음형 녹음")).to_be_disabled()
        a.field("높은 음",65)
        a.field("희망 시작음",65)
        expect(t).to_contain_text("상하한에 맞춰")
        a.shot("comfort-bound")
        wait_record(a,"이 음형 녹음","같은 소절 준비 후")
        a.button("같은 소절 준비 후 녹음").click()
        expect(t).to_have_attribute("data-tool","N055")
        wait_record(a,"● 준비 후","먼저 체감")
        pair=[x["cond"] for x in a.takes() if x["source"]==first["source"]]
        assert len(pair)==2 and all(pair[0][k]==pair[1][k] for k in ["tempo","key","range"]),pair
        print("N056 reject wide leap, adjust start, return to the same passage and N055 clock OK",flush=True)

def cells():
    with demo(360,780,hz=220) as a:
        p,t=a.p,a.tool
        a.open("N057")
        a.field("낮은 음",57)
        a.field("높은 음",59)
        sel=t.get_by_label("확인할 칸")
        expect(sel).to_have_value("57")
        a.button("이 칸 건너뛰기").click()
        expect(sel).to_have_value("58")
        sel.select_option("57")
        expect(a.textbutton("이 음형 녹음")).to_be_disabled()
        a.button("다시 포함").click()
        expect(sel).to_have_value("57")
        wait_record(a,"이 음형 녹음","측정과 체감 저장")
        a.open("N057")
        a.field("편안함",4)
        a.button("측정과 체감 저장").click()
        expect(sel).to_have_value("58")
        row=entries(a,"N057")[0]
        assert row["tag"]=="あ" and row["value"]==57 and row["values"][:3]==[1,1,4], row
        t.locator("summary").filter(has_text="도달 여부").click()
        expect(t).to_contain_text("편안함 4/5")
        expect(t).to_contain_text("도달 ·")
        a.shot("range-gap")
        print("N057 pending on return, exclude, include, confidence and comfort recorded separately OK",flush=True)

def shifts():
    with demo() as a:
        p,t=a.p,a.tool
        a.open("N058")
        a.field("낮은 음",57)
        a.field("높은 음",60)
        a.field("BPM",180)
        t.get_by_label("모음",exact=True).select_option("い")
        expect(a.button("+ ↗")).to_have_count(0)
        wait_record(a,"이 음형 녹음","전환 느낌")
        a.field("↗ 높은 음",58)
        a.field("↘ 낮은 음",59)
        a.button("+ ↗").click()
        a.button("+ ↘").click()
        rows=entries(a,"N058")
        assert rows[0]["values"]==[59,60] and rows[1]["values"]==[57,58]
        assert rows[0]["link"]==rows[1]["link"]==rows[2]["id"] and rows[0]["range"][0]==rows[1]["range"][1]
        for arrow in ["↗","↘"]:
            a.textbutton("▶ "+arrow).click()
            expect(t.locator(".tool-stop")).to_be_visible()
        chart=t.locator(".warm-shifts")
        expect(chart.locator("line")).to_have_count(2)
        chart.scroll_into_view_if_needed()
        assert chart.locator("svg").bounding_box()["height"]>58
        a.shot("directions")
        a.textbutton("▶ ↗").click()
        stop=t.locator(".tool-stop")
        expect(stop).to_be_visible()
        assert stop.evaluate("b=>getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)'")
        a.shot("direction-play")
        t.get_by_label("모음",exact=True).select_option("お")
        expect(chart).to_have_count(0)
        t.get_by_label("모음",exact=True).select_option("い")
        a.field("BPM",170)
        expect(chart).to_have_count(0)
        print("N058 direction-specific segments, ranges and same vowel and tempo only OK",flush=True)

def activities():
    with demo(320,760) as a:
        p,t=a.p,a.tool
        lo,hi=p.evaluate("""async()=>{
            const z=Math.floor(Date.now()/60000)*60000
            const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
            const tx=db.transaction('index','readwrite')
            tx.objectStore('index').put({id:'vocal',profile:'내 연습',source:'demo',title:'8 min',seconds:480,created:z-120000,conditions:{device:'mic',intent:'따라 부르기'}},'vocal')
            await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
            db.close()
            const local=t=>new Date(t-new Date(t).getTimezoneOffset()*60000).toISOString().slice(0,16)
            return [local(z-1200000),local(z)]
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.open("N059")
        for i,value in enumerate([lo,hi]):t.locator('input[type=datetime-local]').nth(i).fill(value)
        expect(t).to_contain_text("녹음과 겹침 8 min")
        assert t.locator('input[type=datetime-local]').first.bounding_box()["width"]>245
        a.textbutton("활동 기록").click()
        totals=t.locator("tbody tr").last.locator("td")
        assert totals.all_text_contents()==["20","8","8","20"],totals.all_text_contents()
        expect(a.button("+ 활동 기록")).to_be_disabled()
        a.button("활동 수정").click()
        t.get_by_label("추정 시간").uncheck()
        t.get_by_label("메모").fill("lesson")
        a.button("활동 수정 저장").click()
        assert len(entries(a,"N059"))==1 and entries(a,"N059")[0]["author"]=="clock"
        expect(t.locator(".tool-line")).to_contain_text("lesson")
        a.shot("weekly-voice")
        a.button("← 7").click()
        assert all(not x for x in t.locator("tbody td").all_text_contents())
        print("N059 20 minutes include 8 recorded, no double count or duplicate, edit and blank week OK",flush=True)

def breath():
    with demo() as a:
        p,t=a.p,a.tool
        seed(a)
        p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        for(const [i,id] of ['four-notes-4','four-notes-5'].entries()){
          for(const table of ['index','audio']){
            const store=tx.objectStore(table), req=store.get(id)
            req.onsuccess=()=>{
              const x=req.result
              if(table==='index')x.conditions.plan=i?'B':'A'
              else{
                x.lyrics={language:'ja',cues:[{t:.2,text:'あ',marks:[1.3]},{t:3.2,text:'い',breath:'✓'},{t:6.2,text:'う'}]}
                x.student.diction=[{vowel:i?1.5:1.3,evidence:.8,phones:'a'},{vowel:3.25,evidence:.75,phones:'i'}]
                const quiet=Array.from({length:87},(_,k)=>({...x.student.frames[0],hz:0,level:-79,t:1.8+k*.016}))
                x.student.frames.splice(100,0,...quiet)
              }
              store.put(x,id)
            }
          }
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.button('레슨 기록').click()
        p.locator('article.record').first.get_by_role("button",name='열기',exact=True).click()
        expect(p.locator('article.record')).to_have_count(0)
        a.open("N060")
        row=t.locator(".tool-line").first
        expect(row).to_contain_text("Δ -200 ms")
        expect(row).to_contain_text("무음 1392 ms")
        expect(row).to_contain_text("다음 진입 +50 ms")
        inp=t.get_by_label("들숨 A")
        expect(inp).to_have_value("")
        t.get_by_label("앞말이 짧은").check()
        a.textbutton("▶ B ↘").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        inp.select_option("no")
        assert entries(a,"N060")[0]["take"]=="four-notes-4"
        expect(t.get_by_label("들숨 B")).to_have_value("")
        a.shot("breath-timing")
        print("N060 measured prior vowel, quiet interval and next entry, manual breath label per take OK",flush=True)

def plans():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N060")
        t.get_by_label("숨과 연결 A").fill("✓")
        a.button("숨표 저장").click()
        t.get_by_label("숨표 위치").select_option(index=1)
        t.get_by_label("숨과 연결 B").fill("✓")
        a.button("숨표 저장").click()
        wait_record(a,"숨 계획 A와 B","숨표 위치",35000)
        takes=a.takes()
        assert len(takes)==2 and sorted(x["cond"]["plan"] for x in takes)==["A","B"]
        expect(t.locator(".tool-line")).to_have_count(2)
        print("N060 mark two positions in Japanese phrase, two rounds assigned to A and B and automatic return OK",flush=True)

if __name__=="__main__":
    tools()
    pair()
    reflect()
    cells()
    shifts()
    activities()
    breath()
    plans()
