"""Synthetic contours, microphone and camera. The user profile is never accessed."""
from next_driver import demo, expect
from next_lessons import local
from next_plan import wait_record
from next_review import seed

def contours(a):
    seed(a)
    p=a.p
    p.evaluate("""async()=>{
      const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
      const tx=db.transaction(['audio','index'],'readwrite')
      for (const id of ['four-notes-4','four-notes-5']){
        const teacher=id.endsWith('4')
        for(const table of ['audio','index']){
          const store=tx.objectStore(table), read=store.get(id)
          read.onsuccess=()=>{
            const row=read.result
            if(table==='index'){
              if(teacher) row.role='강사 시범'
              row.conditions.input={agc:false}
              row.conditions.bpm=120
            }else{
              const x=row.student
              x.samples.fill(0)
              row.backing=new Float32Array(x.samples.length).fill(.12)
              row.backing.fill(0,10.8*44100)
              let phase=0
              x.frames.forEach((f,k)=>{
                const i=k%100,j=Math.floor(k/100), t=i*.016, delay=teacher?.3:.5
                let pitch=[60,62,64,69][j]
                if(j===0||j===2) pitch+=i<15?-1.8*(15-i)/15:i>=86?-(i-86)*.13:i>45&&i<56?-1.7*Math.sin((i-45)*Math.PI/11):0
                if(j===1) pitch+=(t<delay?0:.38*Math.sin(10*Math.PI*(t-delay)))-.2*t
                f.hz=440*2**((pitch-69)/12)
                f.level=-22-(teacher?6:0)-(j===3?Math.max(0,i-82)*1.05:Math.abs(i-40)*.1)
                f.peak=f.level+3
                for(let n=Math.ceil(f.t*44100), end=Math.ceil((f.t+.016)*44100); n<end; n++){
                  phase+=f.hz*2*Math.PI/44100
                  x.samples[n]=10**(f.peak/20)*Math.sin(phase)
                }
              })
            }
            store.put(row,id)
          }
        }
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
      db.close()
    }""")
    p.reload()
    p.locator('.studio').wait_for()
    a.button("레슨 기록").click()
    p.locator("article.record").first.get_by_role("button",name="열기",exact=True).click()
    expect(p.locator('article.record')).to_have_count(0)

def hear(a,label):
    a.textbutton(label).click()
    stop=a.tool.locator(".tool-stop")
    expect(stop).to_be_visible()
    stop.click()

def curves():
    with demo() as a:
        p,t=a.p,a.tool
        contours(a)
        a.open("N043")
        t.get_by_label("표현",exact=True).select_option("rise")
        expect(t.locator(".tool-line")).to_have_count(2)
        hear(a,"이어 듣기")
        a.textbutton("채택").click()
        assert len(local(p)["criteria"]["piano-fixture"]["expression"])==1
        a.button("후보 숨기기").click()
        expect(t.locator(".tool-line")).to_have_count(1)
        a.textbutton("숨긴 후보 복원").click()
        a.button("채택 취소").click()
        assert not local(p)["criteria"]["piano-fixture"]["expression"]
        expect(t.locator(".tool-line")).to_have_count(2)
        print("N043 listen in sequence, accept, hide, restore, undo OK",flush=True)
        a.open("N044")
        t.get_by_label("한 음 선택").select_option("1")
        expect(t).to_contain_text("시범과의 차이")
        expect(t).to_contain_text("이후 폭")
        t.get_by_label("길이를 100%").check()
        a.field("목표 시작 박",2.25)
        a.button("목표 저장").click()
        a.shot("vibrato")
        t.get_by_label("한 음 선택").select_option("2")
        expect(t.get_by_label("목표 시작 박")).to_have_value("2")
        t.get_by_label("한 음 선택").select_option("1")
        expect(t.get_by_label("목표 시작 박")).to_have_value("2.25")
        a.textbutton("밀림과 떨림 듣기").click()
        expect(t).to_have_attribute("data-tool","N045")
        for label in ["가상 · 밀림","가상 · 떨림","▶ 원음"]:
            hear(a,label)
        assert len(a.takes())==6
        print("N044 per-note goal, aligned first cycles. N045 two auditions and unmodified take OK",flush=True)
        a.open("N046")
        expect(t).to_contain_text("중앙값 기준 dB")
        t.get_by_label("중심어").fill("あ")
        a.field("최대 지점 (초)",3.7)
        a.button("강약 목표 저장").click()
        a.open("N046")
        expect(t.get_by_label("중심어")).to_have_value("あ")
        expect(t.get_by_label("최대 지점 (초)")).to_have_value("3.7")
        hear(a,"▶ 원래 크기")
        a.open("N047")
        t.locator(".tool-range summary").click()
        a.button("곡 전체").click()
        expect(t).to_contain_text("반주 쉼 후보")
        expect(t).to_contain_text("00:10.8")
        expect(t).to_contain_text("피치 종료")
        t.get_by_label("마지막 모음").select_option("cut")
        hear(a,"▶ 끝음")
        a.shot("release")
        print("N046 restored focus and level. N047 release with backing rest OK",flush=True)

def grouping():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N048")
        base=t.locator(".tool-range").inner_text()
        t.get_by_label("묶음",exact=True).select_option("2+2+2")
        t.get_by_label("강조",exact=True).select_option(index=1)
        expect(t.get_by_label("강조",exact=True)).to_have_value("1")
        t.get_by_label("소리",exact=True).select_option("た")
        names=t.locator(".jp-units span").all_inner_texts()
        assert len(names)>=4 and names[1].startswith("›") and not names[0].startswith("›"),names
        hear(a,"강조 듣기")
        wait_record(a,"음형으로 부르기","원래 가사로 돌아가기")
        expect(t).to_contain_text("2+2+2 · 강조 2 · た")
        a.shot("run-drill")
        a.button("원래 가사로 돌아가기").click()
        expect(t.locator(".tool-range")).to_have_text(base,use_inner_text=True)
        expect(t.get_by_label("묶음",exact=True)).to_have_value("2+2+2")
        assert names==t.locator(".jp-units span").all_inner_texts()
        a.textbutton("일본어 가사 확인").click()
        expect(t.locator(".jp-focus")).to_be_visible()
        print("N048 pattern recording, shifted accent, original phrase and trainer restored OK",flush=True)

def models():
    with demo(480,860) as a:
        p,t=a.p,a.tool
        a.practice(1)
        a.open("N049")
        for i in range(3):
            t.get_by_label("스타일").select_option(str(i))
            t.get_by_label("해석과 의도").fill("example"+str(i))
            t.get_by_label("허용할 차이").fill("allowed"+str(i))
            a.button("선택한 녹음 붙이기").click()
        rows=t.locator('.tool-line')
        expect(rows).to_have_count(3)
        t.get_by_label("내 해석으로 부르기").check()
        t.get_by_label("내가 바꿔").fill("softer")
        wait_record(a,"● 내 해석","스타일")
        expect(rows).to_have_count(4)
        original=[e for e in local(p)["entries"] if e["tool"]=="N049"]
        assert original[0]["link"]==original[1]["id"] and original[0]["data"]=="allowed2" and "softer" in original[0]["text"]
        rows.first.get_by_role("button",name="떼기").click()
        expect(rows).to_have_count(3)
        expect(rows.last).to_contain_text("allowed2")
        expect(rows.last).to_contain_text("softer")
        print("N049 three examples, independent teacher and personal notes, snapshot retained OK",flush=True)
        a.open("N050")
        expect(a.button("선택한 녹음 붙이기")).to_be_disabled()
        t.get_by_label("교사가 붙인").fill("こぶし、しゃくり")
        t.get_by_label("허용할 차이").fill("teacher review")
        a.field("기준음",60.3)
        a.field("마디",8)
        a.field("박",2.5)
        a.button("선택한 녹음 붙이기").click()
        expect(rows.first).to_contain_text("C4 +30 ct")
        expect(rows.first).to_contain_text("#8 ♩ 2.50")
        wait_record(a,"● 모방","스타일")
        book=local(p)
        step=next(e for e in book["entries"] if e["tool"]=="N050" and e.get("link"))
        take=next(v for v in a.takes() if v['id']==step["take"])
        assert step["values"]==[60.3,8,2.5] and take["match"] is None and take["cond"]["intent"]=="가창 표현"
        a.shot("jp-ornament")
        print("N050 teacher naming, fractional tonic, beat, non-scored recording OK",flush=True)
        a.open("N051")
        t.get_by_label("예시",exact=True).select_option("new")
        a.button("다음 소리").click()
        expect(t).not_to_contain_text("teacher review")
        expect(p.locator(".dialog-head")).not_to_contain_text("スキスキ星人")
        expect(a.button("こぶし")).to_be_disabled()
        hear(a,"▶ X")
        for label in ["こぶし","しゃくり"]:a.button(label).click()
        a.field("근거 시작",0.3)
        a.field("근거 끝",1.2)
        t.get_by_label("어디에서").fill("first entry")
        hear(a,"근거 구간")
        a.button("나란히 확인").click()
        expect(t).to_contain_text("teacher review")
        expect(t).to_contain_text("✓ 1")
        expect(a.button("다음 소리")).to_have_count(0)
        a.shot("jp-quiz")
        t.get_by_label("예시",exact=True).select_option("known")
        a.button("다음 소리").click()
        hear(a,"▶ X")
        a.button("판단 보류").click()
        expect(t).to_contain_text("× 0")
        logs=[e for e in local(p)["entries"] if e["tool"]=="N051"]
        assert [e["tag"] for e in logs]==["?","✓"] and abs(logs[1]["range"][1]-logs[1]["range"][0]-.9)<.001
        print("N051 hidden example, multi-answer and anchored segment, withheld excluded OK",flush=True)

def scene():
    with demo(390,844,permissions=['camera','microphone']) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N052")
        t.get_by_label("문장",exact=True).select_option(index=1)
        t.get_by_label("말을 건넬").fill("partner")
        for side,name in enumerate(["대사","노래"]):
            a.textbutton("오디션 촬영본 →").click()
            expect(t).to_have_attribute("data-tool","I07")
            t.get_by_label("오디션·파트").fill("clip"+str(side))
            for s in ["음성 녹음 및 기기 보관 동의","카메라 촬영 및 기기 보관 동의"]:
                t.get_by_label(s).check()
            a.textbutton("촬영 시작").click()
            a.textbutton("곡 시작").click()
            p.wait_for_timeout(1410)
            a.textbutton("■").click()
            expect(t.locator(".tool-line")).to_have_count(side+1)
            a.textbutton("← 배역과 대사 리허설").click()
            expect(t.get_by_label("문장",exact=True)).to_have_value("1")
            expect(t.get_by_label("말을 건넬")).to_have_value("partner")
            t.get_by_label("동작과").fill("move"+str(side))
            t.get_by_role("combobox",name=name,exact=True).select_option(index=1)
            vid=t.locator("video")
            expect(vid).to_have_attribute("aria-label",name)
            p.wait_for_function("document.querySelector('.tool-detail video')?.readyState>=1")
            vid.evaluate("(v,t)=>{v.currentTime=t}",.2+side*.5)
            p.wait_for_timeout(180)
            a.button("지금 장면 표시").click()
        rows=t.locator(".tool-line")
        expect(rows).to_have_count(2)
        marks=[e for e in local(p)["entries"] if e["tool"]=="N052"]
        for i,m in enumerate(reversed(marks)):
            assert abs(m["value"]-.2-i*.5)<.09 and m["link"] and not m.get("media") and not m.get("take"),m
        a.open("N052")
        a.button("노래").click()
        p.wait_for_function("document.querySelector('.tool-detail video')?.currentTime >= .6")
        rows.last.get_by_role("button").filter(has_text="▶").click()
        expect(t.locator("video")).to_have_attribute("aria-label","대사")
        p.wait_for_function("!document.querySelector('.tool-detail video')?.paused")
        t.get_by_label("질문 또는").fill("response")
        rows.last.get_by_role("button",name="답장",exact=True).click()
        expect(rows.last).to_contain_text("response")
        expect(rows.last.get_by_role("button",name="표시 삭제")).to_be_disabled()
        a.shot("two-scenes")
        t.get_by_label("문장",exact=True).select_option(index=0)
        expect(rows).to_have_count(0)
        expect(t.locator("video")).to_have_count(0)
        print("N052 two camera takes, line and note retained, individual cue times, reply and isolation OK",flush=True)

if __name__=="__main__":
    curves()
    grouping()
    models()
    scene()
