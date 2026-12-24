"""Task evidence, voice-only intervals, dated recall and JP markings on synthetic assets."""
from next_driver import demo, expect
from next_lessons import local
from next_review import seed

def fixture(a):
    seed(a)
    p=a.p
    p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        for(let i=0;i<6;i++){
          const key='four-notes-'+i
          const change=(store,edit)=>{
            const s=tx.objectStore(store),r=s.get(key)
            r.onsuccess=()=>{const item=r.result;edit(item);s.put(item,key)}
          }
          change("audio",song=>{
            if(i<4)return
            song.lyrics={language:"ja",cues:[
              {t:.2,text:"あいっ",marks:[.2,.73,1.2]},
              {t:3.2,text:"あ"},{t:6.2,text:"あ"},{t:9.2,text:"あ"}]}
            song.student.diction=[{phones:"a",evidence:.97,vowel:.2,parts:[
              {phones:"a",evidence:.97,vowel:.2},
              {phones:"i",evidence:.97,vowel:.8,coda:1.25},null]},
              {phones:"a",evidence:.97,vowel:3.25},null,null]
            for(let f of song.student.frames) if(f.t>=6&&f.t<8){f.hz=0;f.level=f.peak=-100;f.clarity=0}
            if(i===4) song.student.samples=song.student.samples.map(x=>.5*x)
          })
          change("index",take=>{
            const mode=i>=4?"rhythm":"pitch"
            take.conditions.criteria={cents:35,length:70,mode,entry:85}
            if(i===4)take.conditions.criteria={entry:85,mode,length:70,cents:35}
            take.observation.assessment={basis:mode,passed:3,assessed:3,pass:100,required:4,verified:3,missing:[3]}
          })
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""")
    p.reload()
    p.locator('.studio').wait_for()
    a.button('레슨 기록').click()
    p.locator('article.record').first.get_by_role("button",name='열기',exact=True).click()
    expect(p.locator('article.record')).to_have_count(0)

def basics():
    with demo() as a:
        p,t=a.p,a.tool
        fixture(a)
        a.open("N001")
        counts=t.locator(".verified-count")
        for expected in ("목표 4","확인 3","기준 충족 3/3","미확인 1"):
            expect(counts).to_contain_text(expected)
        a.textbutton("3 목표 듣기").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.shot('first-missing')
        a.open("B04")
        expect(t).to_contain_text("먼저 들을 음 3")
        a.open("N002")
        expect(t.get_by_label('기준',exact=True)).to_have_value('rhythm')
        expect(t.locator('.tool-line').filter(has_text='ct')).to_have_count(0)
        a.button('참고 지표 표시').click()
        expect(t.locator('.tool-line').filter(has_text='ct').first).to_be_visible()
        t.get_by_label('기준',exact=True).select_option("pitch")
        a.open("A03")
        expect(t.locator('.tool-callout')).to_contain_text('리듬')
        a.open("B01")
        expect(t.locator('.tool-line').first).to_be_visible()
        expect(t.locator('.tool-line').filter(has_text='ct')).to_have_count(0)
        expect(t.locator('.tool-line').first).to_contain_text("길이")
        a.open("N012")
        expect(t).to_contain_text("같은 조건")
        a.open("N006")
        t.get_by_label("녹음마다 처음 나온 음만").check()
        expect(t.locator('details summary').filter(has_text='음 /').first).to_be_visible()
        a.open("N007")
        expect(t).to_contain_text("구간을 줄이거나")
        print("N001, N002, N006, N007, N012 checked/held, task rubric, pitch samples, no unjustified matches and re-ordered criteria OK",flush=True)
        a.open("N008")
        line=t.locator('.jp-phase').filter(has_text='いっ')
        expect(line).to_contain_text("2000 ms")
        line.locator('summary').click()
        end=line.get_by_label('끝 시각 (초)')
        end.fill("1.4")
        end.press('Tab')
        line.get_by_text("끝 확인",exact=True).click()
        expect(line).to_contain_text('150 ms')
        a.shot('confirmed-end')
        a.open("F04")
        expect(line).to_contain_text('150 ms')
        line.locator('summary').click()
        line.get_by_text('끝 시각 지우기').click()
        expect(line).not_to_contain_text('150 ms')
        a.open('F05')
        t.get_by_label("표기",exact=True).fill("あ")
        t.get_by_label("허용 발음",exact=True).fill("a")
        checks=t.get_by_role('checkbox')
        expect(checks).to_have_count(4)
        checks.nth(1).check()
        a.button("체크한 곳에만 적용").click()
        expect(t).to_be_visible()
        a.open("F04")
        expect(t.locator(".tool-line").filter(has_text="あ · a")).to_have_count(1)
        print("N008, N009 inner-mora coda start, gap, explicit duration, removal and one selected occurrence OK",flush=True)
        for code in ["N011","C02"]:
            a.open(code)
            t.get_by_label("청취 음량만 맞추기").check()
            expect(t).to_contain_text("공통 발성 구간")
            expect(t).to_contain_text("-6")
            if code=="C02":
                a.button("현재").click()
                expect(t.locator('.tool-stop')).to_be_visible()
                a.button("이전").click()
                t.get_by_label("청취 음량만 맞추기").uncheck()
                expect(t.locator('.tool-stop')).to_have_count(0)
        print("N011 blind and synchronized playback show the same shared-voice gain OK",flush=True)
        a.open("N005")
        a.button("복습 예약").click()
        expect(a.button("도움 없이 첫 시도")).to_be_disabled()
        assert local(p)['entries'][0]["tool"]=="B03"
        p.evaluate("""()=>{
          const id='stvorhy-coach-v1/내 연습',b=JSON.parse(localStorage[id])
          const old=b.entries[0]; old.due=Date.now()-86400000;old.values=[3]
          b.entries.unshift({...old,id:crypto.randomUUID(),link:old.id,at:Date.now(),due:undefined})
          localStorage[id]=JSON.stringify(b)
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.open('B03')
        expect(a.button("도움 없이 첫 시도")).to_be_disabled()
        p.evaluate("""()=>{
          const now=Date.now()+86400000*4;Date.now=()=>now;window.dispatchEvent(new Event("focus"))
        }""")
        expect(a.button("도움 없이 첫 시도")).to_be_enabled()
        print("N005 linked date and returning from sleep update the same recall action OK",flush=True)
if __name__=="__main__":
    basics()
