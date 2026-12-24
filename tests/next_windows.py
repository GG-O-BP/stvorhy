"""Clock and coverage checks for a synthetic score and deterministic JP recognition events."""
from next_driver import demo, expect
from next_lessons import assign, teacher


def aggregates():
    with demo(390, 900) as a:
        p,t=a.p,a.tool
        assign(a,5)
        teacher(a,True)

        def prepare(meter=3,hold=False):
            p.evaluate("""async ([meter,hold])=>{
              const profile='내 연습', key='stvorhy-coach-v1/'+profile
              const book=JSON.parse(localStorage[key])
              const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
              const tx=db.transaction(['audio','index'],'readwrite')
              const notes=Array.from({length:12},(_,i)=>({note:60+i,start:i,end:i+1}))
              const sheet={title:'12',meter:[meter,4],tempo:[{at:0,bpm:120}],selected:0,parts:[{name:'A',gain:1,notes}]}
              const guide={start:0,frames:[],samples:Float32Array.from({length:6*44100},(_,i)=>.12*Math.sin(i*2*Math.PI*220/44100))}
              for (const [i,task] of book.tasks.entries()){
                task.range=[0,6];task.tempo=1
                const x=book.entries.find(e=>e.tool==='K01'&&e.link===task.id)
                x.done=true
                const material={song:{sheet,guide,uid:task.source,name:'12',kind:'건반 음형',duration:6}}
                tx.objectStore('audio').put(material,'coach/'+encodeURIComponent(profile)+'/'+task.id)
              }
              const samples=tx.objectStore('index'), request=samples.getAll()
              request.onsuccess=()=>{
                for(const row of request.result){
                  row.conditions.range=[0,6];row.conditions.tempo=1
                  row.observation=hold?{assessment:{reason:'input'},issues:[{kind:'hold',start:0,end:6}]}:
                     {issues:[.2,1.8,2.3,3.2,4.3,5.1].map(t=>({kind:'pitch',start:t,end:t+.05}))}
                  if(hold==='second'&&row.id==='practice-0-0') {
                    row.observation={issues:[]}; row.edits=[{range:[2,2.35],action:'보류'}]
                  }
                  samples.put(row,row.id)
                }
              }
              await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onerror=fail})
              localStorage[key]=JSON.stringify(book)
              db.close()
            }""",[meter,hold])
            p.reload()
            p.locator('.studio').wait_for()

        for meter,n in [(3,4),(4,3)]:
            prepare(meter)
            a.open('N003')
            rows=t.locator('.tool-line').filter(has_text='n=5')
            expect(rows).to_have_count(n)
            for i in range(n):
                expect(rows.nth(i)).to_contain_text("마디 "+str(i+1))
                expect(rows.nth(i)).to_contain_text("음정 5")
                expect(rows.nth(i)).to_contain_text("재시도 0")
            second=rows.nth(1).get_by_role('button').filter(has_text='▶')
            expect(second).to_contain_text("00:01.50" if n==4 else "00:02.00")
            second.click()
            expect(t.locator(".tool-stop")).to_contain_text("00:03.00" if n==4 else "00:04.00")
            a.shot("meter-"+str(meter))
            t.locator(".tool-stop").click()
        print('N003 six seconds at 120 BPM, four 3/4 and three 4/4 measures, per-bar guide playback OK',flush=True)
        for phase in [True,'second']:
            prepare(3,phase)
            a.open('N004')
            expect(t).to_contain_text('녹음 전체 입력 보류 · 장비 점검 · 5')
            if phase is True:
                expect(t).to_contain_text('특정 구간에서 반복된 어려움이 없습니다')
                expect(t).not_to_contain_text('n=5')
            else:
                rows=t.locator('.tool-line').filter(has_text='n=5')
                expect(rows).to_have_count(1)
                expect(rows).to_contain_text('마디 2')
                expect(rows).to_contain_text('보류 1')
                a.shot("local-hold")
                t.get_by_label("private-student-4").uncheck()
                expect(rows).to_have_count(0)
                expect(t).not_to_contain_text('녹음 전체 입력 보류')
        print("N004 whole-input holds, single local hold and per-person minimum OK",flush=True)


def coverage():
    """Use predictable worker replies here, actual offline model jobs in next_offline."""
    from next_review import seed
    from next_research import select
    with demo() as a:
        p,t=a.p,a.tool
        seed(a)
        p.evaluate("""async()=>{
          const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
          const tx=db.transaction(['audio','index'],'readwrite')
          const id='four-notes-5'
          for (const store of ['audio','index']){
            const s=tx.objectStore(store),q=s.get(id)
            q.onsuccess=()=>{
              const x=q.result
              if(store==='audio'){
                x.duration=55
                x.lyrics={language:'ja',cues:[
                  {text:'あ'.repeat(420)+'い',t:.5},
                  {text:'う',t:43,locked:true},
                  {text:'え',t:50}
                ]}
                x.guide.samples=new Float32Array(44100*55)
                x.student.start=.25
                x.student.samples=new Float32Array(44100*54)
              } else {
                x.seconds=54;x.conditions.range=[.25,54.25];x.conditions.span=55
              }
              s.put(x,id)
            }
          }
          await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onerror=fail})
          db.close()
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.button("레슨 기록").click()
        p.locator('article.record').first.get_by_role("button",name='열기',exact=True).click()
        expect(p.locator('article.record')).to_have_count(0)
        p.evaluate("""()=>{
          const Native=Worker
          window.blocks=0
          window.stopAt=2
          window.Worker=class{
            constructor(url,opts){
              if(!String(url).includes('lyrics.worker'))return new Native(url,opts)
            }
            postMessage({anchors,duration}){
              let data={done:true,blocks:[[]]}
              if(anchors){
                window.blocks++
                if(window.blocks===window.stopAt) return
                const clipped=duration<43.6
                const start=duration>30?(clipped?.25:0):42.35
                const cues=[{t:.5,text:'あ'.repeat(420)+'お'},{t:43,text:'う'},{t:50,text:'か'}]
                data.cues=cues.map(c=>({...c,t:c.t-start})).filter(c=>c.t>=0&&c.t<duration)
              }
              setTimeout(()=>{if(!this.closed)this.onmessage({data})},10)
            }
            terminate(){this.closed=true}
          }
        }""")
        a.open("N010")
        select(a,0,55)
        status=t.locator("p[role=status]").filter(has_text="확인한 범위")
        a.button("선택한 소절 인식").click()
        p.wait_for_function("window.blocks===2")
        expect(status).to_contain_text("00:43.00")
        expect(status).to_contain_text("이후 미검사")
        expect(a.button("잠기지 않은 글자에 적용")).to_be_disabled()
        a.button("취소").click()
        expect(status).to_contain_text("이후 미검사")
        expect(a.button("잠기지 않은 글자에 적용")).to_be_enabled()
        a.button("잠기지 않은 글자에 적용").click()
        expect(t.get_by_label("가사 수정 · 0.50")).to_have_value("あ"*420+"お")
        expect(t.get_by_label("가사 수정 · 50.00")).to_have_value("え")
        expect(t.get_by_label("잠금 · う")).to_be_checked()
        a.textbutton("적용 취소").click()
        expect(t.get_by_label("가사 수정 · 0.50")).to_have_value("あ"*420+"い")
        p.evaluate("window.stopAt=3")
        a.button("선택한 소절 인식").click()
        p.wait_for_function("window.blocks===3")
        a.button("취소").click()
        expect(status).to_contain_text("이후 미검사")
        expect(a.button("잠기지 않은 글자에 적용")).to_have_count(0)
        a.open('F08')
        select(a,0,55)
        a.button("선택한 소절 인식").click()
        expect(status).to_contain_text("이전 미검사")
        expect(status).to_contain_text("00:54.25")
        expect(status).to_contain_text("이후 미검사")
        expect(t).to_contain_text("다른 소리 후보 2")
        for text in ("い → お","え → か"):
            expect(t.locator(".tools").filter(has_text=text)).to_have_count(1)
        a.shot('jp-unchecked')
        print('N010 controlled decoder events at char 421 and after lock, cancel before and after a window, undo and real track span OK',flush=True)


if __name__=='__main__':
    aggregates()
    coverage()
