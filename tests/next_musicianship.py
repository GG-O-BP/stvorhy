"""Revisit a missed interval and carry the original selection through short retries."""
from next_driver import demo,expect
from next_lessons import local
from next_plan import wait_record
from next_review import seed

def ear():
    with demo() as a:
        p,t=a.p,a.tool
        seed(a,interval=2)
        a.open('N073')
        answer=a.textbutton("2반음")
        expect(answer).to_be_disabled()
        a.textbutton("간격 듣기").click()
        answer.click()
        expect(t).to_contain_text('듣기 ✓')
        expect(t).to_contain_text('C4 → D4')
        expect(t).to_contain_text('あ い')
        a.shot('interval-quiz')
        wait_record(a,"● 1 허밍","원래 소절로")
        expect(t.locator('.next-match')).to_contain_text('듣기 ✓')
        expect(t.locator('.next-match')).to_contain_text('부르기')
        a.textbutton('원래 소절로').click()
        expect(t).to_contain_text('허밍 · -')
        wait_record(a,"● 2 원래 가사","● 3")
        expect(t).to_contain_text('듣기 ✓')
        expect(t).to_contain_text('원래 소절 ·')
        a.field('다른 키',3)
        a.textbutton('D♯4 → F4').click()
        wait_record(a,"● 3 다른 키에 적용","원래 소절로")
        a.textbutton("원래 소절로").click()
        expect(t).to_contain_text('다른 키 ·')
        entries=[x for x in local(p)['entries'] if x['tool']=='N073']
        assert [e['author'] for e in entries]==['transfer','lyrics','hum','answer'],entries
        q=entries[-1]
        assert q["tag"]=="✓" and all(x["link"]==q["id"] and x["take"] for x in entries[:-1]),entries
        assert abs(entries[-2]['values'][4]+200)<18 and entries[0]['value']==3,entries
        assert entries[1]['source']==q['source'] and entries[1]['range'][1]<4 and entries[2]['source']!=q['source']
        a.shot('interval-return')
        print('N073 hear first, correct identification distinct from flat sung interval, 3 linked attempts and retained phrase OK',flush=True)

def dictate():
    with demo(390,844,permissions=[]) as a:
        p,t=a.p,a.tool
        a.open("N074")
        a.field('마디',3)
        a.field("재생 한도",1)
        t.get_by_label("음계").select_option("1")
        t.get_by_label("못갖춘마디").check()
        rows=t.locator(".tool-line").filter(has=p.locator("select"))
        expect(rows).to_have_count(4)
        expect(rows.first.locator("select")).to_have_count(1)
        play=a.textbutton('BPM')
        play.click()
        expect(t.locator(".tool-stop")).to_be_visible()
        expect(a.button("마디별 확인")).to_be_disabled()
        pad=a.textbutton("두드리기")
        pad.click()
        p.wait_for_timeout(510)
        pad.click()
        expect(t).to_contain_text("탭한 칸 · 1 · 2")
        t.locator(".tool-stop").click()
        expect(play).to_be_disabled()
        rows.first.locator("select").select_option('60')
        a.button("마디별 확인").click()
        expect(rows.first).to_contain_text("탭 ✓")
        expect(rows.first.locator("button")).to_have_count(0)
        expect(rows.nth(1)).to_contain_text("▶ 쉼")
        expect(rows.nth(2)).to_contain_text("붙임")
        expect(t.locator(".next-match[role=status]")).to_contain_text("리듬")
        rows.nth(1).get_by_role("button",name="▶ 쉼",exact=True).click()
        expect(t.locator(".tool-stop")).to_be_visible()
        rows.nth(2).get_by_role("button").first.click()
        expect(t.locator(".tool-stop")).to_be_visible()
        saved=next(x for x in local(p)["entries"] if x["tool"]=="N074")
        assert saved['text'].startswith('1 / 13') and saved['value']==1 and saved['values']==[0,1],saved
        a.shot('dictation-tie')
        a.button("새 문제").click()
        expect(play).to_be_enabled()
        expect(t).to_contain_text("탭한 칸 · —")
        assert not a.takes()
        print('N074 pickup + 3 bars, no microphone, capped plays, separate tap result, replay errors with ties and rest OK',flush=True)

def sight():
    from next_lessons import teacher
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        teacher(a,True)
        a.open("N075")
        a.field("BPM",210)
        t.get_by_label("박자",exact=True).select_option("3")
        score=t.locator(".score-paper svg").first
        expect(score).to_be_visible(timeout=15000)
        start=a.textbutton("초견 녹음")
        expect(start).to_be_disabled()
        a.button("강사 승인").click()
        expect(start).to_be_enabled()
        expect(a.button("승인 악보로 과제 만들기")).to_be_visible()
        a.textbutton("미리 듣기").click()
        expect(a.textbutton("연습 녹음")).to_be_enabled()
        expect(a.button("승인 악보로 과제 만들기")).to_have_count(0)
        a.button("같은 난도 새 선율").click()
        expect(start).to_be_disabled()
        a.button("강사 승인").click()
        a.shot('equivalent-score')
        start.click()
        expect(p.locator(".stage-mode")).to_be_visible()
        expect(t).to_have_attribute("data-tool","N075",timeout=22000)
        entries=[x for x in local(p)['entries'] if x['tool']=='N075']
        marks=[x for x in entries if x['tag']=='approval']
        attempt=next(x for x in entries if x['tag']=='test')
        def pitches(x):return [int(q.split(',')[0]) for q in x['data'].split('/')]
        assert len(marks)==2 and marks[0]['values']==marks[1]['values']==attempt['values'],entries
        assert pitches(marks[0])!=pitches(marks[1]) and attempt['link']==marks[0]['id']
        assert max(pitches(marks[0]))==max(pitches(marks[1]))==69
        assert any(x['role']=='실전' and x['id']==attempt['take'] for x in a.takes())
        expect(a.textbutton("초견 녹음")).to_be_disabled()
        a.textbutton('원래 소절로').click()
        print('N075 same settings, different tune, prehear forces practice, teacher approval tied to score, fresh test OK',flush=True)

def notation():
    from next_research import select
    with demo() as a:
        p,t=a.p,a.tool
        seed(a,interval=2)
        a.open("N076")
        select(a,.1,5.92)
        a.field('전체 이조',3)
        a.field('전조할 음 번호',2)
        second=t.locator("button[aria-pressed]").filter(has_text="2 ·").first
        expect(second).to_contain_text("Do")
        expect(second).to_contain_text("Fa F4")
        expect(t.get_by_label('새 으뜸음 F4')).to_have_value("62")
        second.click()
        expect(a.button('▶ #2')).to_be_visible()
        for label in ['숫자보','고정도','오선보']:
            t.get_by_label(label,exact=True).uncheck()
        expect(t.locator('.score-paper')).to_have_count(0)
        expect(second).not_to_contain_text("F4")
        expect(second).to_contain_text("Do")
        a.shot("notation-layers")
        a.textbutton("가리고 부르기").click()
        stage=p.locator(".stage-mode")
        expect(stage).to_be_visible()
        expect(stage).to_contain_text("Do",timeout=10000)
        expect(stage).not_to_contain_text("F4")
        expect(t).to_contain_text('가린 표기',timeout=16000)
        expect(t.get_by_label("숫자보")).not_to_be_checked()
        expect(t.get_by_label("전체 이조")).to_have_value("3")
        a.shot('notation-return')
        a.textbutton("원래 소절로").click()
        expect(t.locator(".tool-range")).to_contain_text("00:00.10 – 00:05.92")
        print('N076 modulation and transposition, movable only during and after singing, original selection retained OK',flush=True)

def impulses(a,checked):
    seed(a)
    p=a.p
    p.evaluate("""async checked=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        const id="four-notes-5"
        for(const store of ["audio","index"]){
          const table=tx.objectStore(store), q=table.get(id)
          q.onsuccess=()=>{
            const v=q.result
            if(store==="audio"){
              v.student.samples.fill(0)
              for(let i=0;i<8;i++){
                let t=.4+i*.5-.04-(checked?0:i*.01)
                let n=Math.round(t*44100)
                for(let j=0;j<1200;j++)v.student.samples[n+j]=.4*Math.sin(.08*j)
              }
              v.sheet={title:"fixture",selected:0,meter:[3,4],tempo:[{at:0,bpm:120}],changes:[{at:3,meter:[6,8]}],parts:[{name:"one",gain:1,notes:[{start:0,end:9,note:60}]}]}
            }else{
              v.conditions.checked=checked
              v.conditions.bpm=120
            }
            table.put(v,id)
          }
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""",checked)
    p.reload()
    p.locator('.studio').wait_for()
    a.button('레슨 기록').click()
    p.locator("article.record").first.get_by_role("button",name='열기',exact=True).click()
    expect(p.locator("article.record")).to_have_count(0)

def drift():
    import re
    for checked in [False,True]:
        with demo() as a:
            p,t=a.p,a.tool
            impulses(a,checked)
            a.open("N077")
            a.field("첫 박 (초)",.4)
            def number(label):
                value=a.textbutton(label).inner_text()
                return float(re.findall(r"[-+]?\d+(?:\.\d+)?(?= ms)",value)[0])
            if checked:
                assert -46<number('첫 박')<-36
                assert abs(number('박당 변화'))<1
                a.textbutton("첫 박").click()
            else:
                expect(t).to_contain_text("지연 미확인")
                expect(t.get_by_role('button').filter(has_text="▶ 첫 박")).to_have_count(0)
                assert -11<number('박당 변화')<-9
            a.textbutton("박당 변화").click()
            expect(t.locator('.tool-stop')).to_be_visible()
            a.shot("drift-"+str(checked))
    print("N077 steady early vs accelerating note attacks, held absolute result when uncalibrated OK",flush=True)

def swing():
    with demo() as a:
        p,t=a.p,a.tool
        impulses(a,True)
        a.open("N078")
        a.button("악보에서 가져오기").click()
        expect(t.get_by_label("박 묶음")).to_have_value("2+2+2 3+3 3+3")
        expect(t.get_by_label("박 단위")).to_have_value("8")
        expect(t.get_by_label("마디",exact=True)).to_have_value("3")
        expect(t.get_by_label("♩ BPM")).to_have_value("120")
        a.button("2+2+3/8").click()
        pattern=t.locator('.next-scroll').inner_text()
        a.button("3+2+2/8").click()
        assert pattern!=t.locator('.next-scroll').inner_text()
        t.get_by_label("숨길 박").select_option('cycle')
        a.field("뒷박 (%)",67)
        expect(t.locator('.next-scroll')).to_contain_text('‐')
        a.shot('swing-group')
        wait_record(a,'안쪽 박까지 녹음','스윙 반영')
        expect(t.get_by_label('뒷박 (%)')).to_have_value("67")
        result=next(x for x in local(p)["entries"] if x["tool"]=="N078" and x.get("take"))
        assert result["values"]==[120,8,3,67] and result["tag"]=="cycle" and result["text"]=="3+2+2",result
        a.textbutton("원래 소절로").click()
        expect(t.locator(".tool-range")).to_contain_text('Four notes')
        print("N078 actual meter changes from score, swing and rotating accents, recording keeps timing OK",flush=True)

def taps():
    with demo(390,844,permissions=[]) as a:
        p,t=a.p,a.tool
        p.evaluate("""()=>{
          const key='stvorhy-coach-v1/내 연습'
          const b=JSON.parse(localStorage[key]||'{}')
          b.pedal="KeyP"
          localStorage[key]=JSON.stringify(b)
        }""")
        seed(a,interval=2)
        before=a.takes()
        a.open("N079")
        t.get_by_label('Space · KeyP').check()
        p.keyboard.press('Space')
        p.wait_for_timeout(120)
        p.keyboard.press('KeyP')
        p.wait_for_timeout(95)
        a.textbutton("두드리기").click()
        p.wait_for_timeout(92)
        p.keyboard.press("KeyP")
        expect(a.textbutton("간격 저장")).to_contain_text("4/4")
        a.textbutton("간격 저장").click()
        expect(t).to_contain_text('저장한 간격 · 3')
        assert a.takes()==before
        assert p.evaluate("async()=> (await navigator.permissions.query({name:'microphone'})).state")!='granted'
        expect(a.textbutton('같은 리듬으로 부르기')).to_be_enabled()
        a.textbutton('두드리기').click()
        expect(a.textbutton('같은 리듬으로 부르기')).to_be_disabled()
        print('N079 no microphone access for keyboard, pedal and pointer taps, pending draft protected OK',flush=True)
    with demo() as a:
        t,p=a.tool,a.p
        a.practice()
        a.open("N079")
        n=int(a.textbutton("간격 저장").inner_text().split('/')[-1])
        t.get_by_label('Space').check()
        for _ in range(n):
            p.keyboard.press('Space')
            p.wait_for_timeout(118)
        a.textbutton("간격 저장").click()
        wait_record(a,'같은 리듬으로 부르기','저장한 간격',20000)
        logs=[x for x in local(p)["entries"] if x["tool"]=="N079"]
        assert logs[0]['link']==logs[1]['id'] and logs[0]['take'] and len(logs[1]['values'])==n
        expect(t).to_contain_text('녹음−두드리기')
        a.shot("tap-vowels")
        print('N079 Japanese vowel tap saved and linked to new sung phrase OK',flush=True)

def tune():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N080")
        p.evaluate("""()=>{
            const start=AudioBufferSourceNode.prototype.start
            window.voices=[]
            AudioBufferSourceNode.prototype.start=function(...args){
                window.voices.push(this)
                return start.apply(this,args)
            }
        }""")
        a.button("▶ 들으며 맞추기").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        offset=t.get_by_label("윗성부")
        for _ in range(14):offset.press("ArrowLeft")
        expect(t).to_contain_text("윗성부 -14 ct")
        p.wait_for_timeout(210)
        detune=p.evaluate("window.voices.slice(-2).map(x=>x.detune.value)")
        assert abs(detune[0])<.1 and abs(detune[1]+14)<.2,detune
        a.button("기준 공개").click()
        expect(t).to_contain_text("5/4 · 386.31 ct")
        a.shot("just-major-third")
        a.button("▶ 기준").click()
        wait_record(a,'지속음에 맞춰 부르기','원래 소절로')
        expect(offset).to_have_value("-14")
        entry=next(q for q in local(p)["entries"] if q['tool']=='N080' and q.get('take'))
        root,index,pure,cents,target,reference=entry['values']
        assert [root,index,pure,cents,reference]==[55,1,1,-14,440] and abs(target-386.314)<.01
        a.textbutton("원래 소절로").click()
        t.get_by_label("순정률").uncheck()
        a.button("기준 공개").click()
        expect(t).to_contain_text("12-TET · 400.00 ct")
        assert a.takes()[0]["source"]!=local(p)["entries"][0]["source"]
        print('N080 live upper detune only, just major third, fixed A4, recorded settings and equal option OK',flush=True)

def roles():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N081")
        first=t.locator('.tool-line').filter(has_text="A · C").first
        second=t.locator('.tool-line').filter(has_text="B · G7").first
        expect(first.get_by_role("button",name="구성음")).to_be_disabled()
        a.textbutton("A → B").click()
        first.get_by_role("button",name="구성음").click()
        second.get_by_role("button",name="긴장음").click()
        expect(first).to_contain_text("근음")
        expect(second).to_contain_text("기본 코드 밖")
        logs=[q for q in local(p)["entries"] if q["tool"]=="N081"]
        assert [q["values"] for q in logs]==[[60,1,1,-1,0],[60,0,0,0,0]],logs
        t.get_by_label("자유 즉흥").check()
        second.get_by_role("button",name="해결 후보").click()
        expect(second).not_to_contain_text("기본 코드 밖")
        expect(second).to_contain_text("C4 → B3")
        expect(second).to_contain_text("C4 → D4")
        a.shot("chord-roles")
        wait_record(a,"C4 → D4","원래 소절로")
        r=next(q for q in local(p)["entries"] if q['tool']=='N081' and q.get('take'))
        assert r['link'] and r['values']==[60,62,1]
        take=next(x for x in a.takes() if x['id']==r['take'])
        assert take['cond']['intent']=='가창 표현' and take['match']==None,take
        a.textbutton("원래 소절로").click()
        print('N081 same C two roles, separate answers, several resolutions and no forced pitch in improvisation OK',flush=True)

if __name__=="__main__":
    ear()
    dictate()
    sight()
    notation()
    drift()
    swing()
    taps()
    tune()
    roles()
