"""A four-note recording with one deliberately low note and a long teaching pause."""
from next_driver import demo, expect
from next_lessons import local

def seed(a,interval=3):
    p=a.p
    p.evaluate("""async interval=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite'),now=Date.now()
        for(const [k,tempo] of [.9,.9,1.1,1.2,1,1].entries()) {
          const id='four-notes-'+k, duration=11/tempo
          const tone=(n)=>440*2**((n-69)/12)
          function track(isVoice){
            const frames=[60,isVoice?61.2:62,64,69].flatMap((n,j)=>Array.from({length:Math.round(100/tempo)},(_,i)=>({
              t:(.2+interval*j)/tempo+i*.016,hz:tone(n),level:-25,peak:-12,clarity:1,confidence:1,ring:0,center:440,air:0})))
            const samples=new Float32Array(Math.ceil(duration*44100))
            for (const f of frames) for(let i=Math.ceil(f.t*44100),end=Math.ceil((f.t+.016)*44100);i<end;i++)samples[i]=.12*Math.sin(i*2*Math.PI*f.hz/44100)
            return {start:0,samples,frames}
          }
          const song={uid:'piano-fixture',name:'Four notes',kind:'연습',duration,student:track(true),guide:track(false)}
          if(interval!==3)song.lyrics={language:"ja",cues:Array.from("あいうえ",(text,i)=>({t:(.2+interval*i)/tempo,text,marks:[(.2+interval*i)/tempo]}))}
          const summary={id,offset:0,profile:'내 연습',role:'수강생',low:60,high:69,title:song.name,source:song.uid,goal:'privateGoal',created:now+k*2000,seconds:duration,match:75,coverage:100,notes:[{t:9.6/tempo,text:'last note'}],
            conditions:{key:0,tempo,gate:-50,latency:0,device:'microphone',a4:440,bpm:100,checked:k!==3,range:[0,duration],span:duration,guide:.5,backing:0,freeTime:false,intent:'따라 부르기'},
            observation:{covered:100,targets:4,matched:4,clip:0,uncertain:0,assessment:{basis:'both',required:4,verified:4,assessed:4,high:0,low:0,total:4,missing:[],pass:tempo===1?75:100}}}
          tx.objectStore('index').put(summary,id)
          tx.objectStore('audio').put(song,id)
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""",interval)
    p.reload()
    p.locator('.studio').wait_for()
    a.button('레슨 기록').click()
    expect(p.locator('article.record')).to_have_count(6)
    p.locator('article.record').first.get_by_role("button",name='열기',exact=True).click()
    expect(p.locator('article.record')).to_have_count(0)

def review():
    with demo() as a:
        p,t=a.p,a.tool
        seed(a)
        a.open('N134')
        chapters=t.locator('[data-chapter]')
        expect(chapters).to_have_count(4)
        old=chapters.last.get_by_role('button').filter(has_text="last note").inner_text()
        for at,role,label in [(1,'demo','first'),(3.45,'q','question'),(6.95,'a','answer')]:
            a.field('표시할 원래 시각',at)
            t.get_by_label("표시 종류").select_option(role)
            t.get_by_label("목차에 붙일 말").fill(label)
            a.textbutton('목차에 표시').click()
            expect(chapters.filter(has_text=label)).to_have_count(1)
        chapters.first.get_by_role('button').filter(has_text='다음과 합치기').click()
        expect(chapters).to_have_count(3)
        expect(chapters.first).to_contain_text("question")
        expect(chapters.last).to_contain_text(old)
        chapters.first.get_by_role('button').filter(has_text='▶').click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator(".tool-stop").click()
        t.get_by_label("목차 검색").fill("답변")
        expect(chapters).to_have_count(1)
        chapters.first.get_by_role('button').filter(has_text='answer').click()
        expect(t.get_by_label('표시할 원래 시각')).to_have_value('6.95')
        a.shot("chapters-joined")
        t.get_by_label("목차 검색").fill("")
        a.textbutton("마지막 합치기 취소").click()
        expect(chapters).to_have_count(4)
        a.textbutton('이 시각에 질문').click()
        t.get_by_label("시간에 남길 질문").fill("at original time")
        a.button("이 구간에 질문 남기기").click()
        assert any(x["range"][0]==6.95 and x["tool"]=="K04" for x in local(p)["entries"])
        print("N134 mark, search by role, join, original clock, undo and K04 handoff OK",flush=True)
        a.open("N133")
        expect(t.locator('.tool-range')).to_contain_text('00:06.95')
        a.textbutton("녹음한 소절 전체").click()
        expect(t.locator('div[role=status]')).to_contain_text('90 BPM')
        for bpm,state in [(90,'연속 확인'),(100,'다시 시도'),(110,'가끔 성공'),(120,'미확인'),(95,'아직 안 해 봄')]:
            expect(t.locator(f'[data-bpm="{bpm}"]')).to_contain_text(state)
        a.shot("tempo-history")
        print("N133 all five categories, latency excluded OK",flush=True)
        a.button("닫기").click()
        a.button("테이크 복습").click()
        a.button("결과를 소리로 듣기").click()
        expect(t).to_have_attribute("data-tool","N131")
        current=t.locator('div[aria-live]')
        expect(current).to_contain_text("첫 번째 음")
        for k,n in [('ArrowDown',2),('ArrowRight',3),('ArrowLeft',2),('ArrowUp',2)]:
            p.keyboard.press(k)
            expect(current).to_have_attribute('data-note-index',str(n))
            expect(current).to_contain_text(('두' if n==2 else '세')+' 번째 음')
        expect(current).to_contain_text("낮음 80")
        for k,source in [('p','원음'),('g','목표음')]:
            p.keyboard.press(k)
            expect(t.locator(".tool-stop")).to_contain_text(source)
        a.shot('hear-results')
        p.keyboard.press('r')
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t.locator(".tool-stop")).to_have_count(0)
        expect(t).to_have_attribute("data-tool","N131",timeout=12000)
        new=next(v for v in a.takes() if not v['id'].startswith('four-notes'))
        lo,hi=new["cond"]["range"]
        assert 2.85<lo<3.2 and 4.8<hi<5.1, (lo,hi)
        print("N131 jumps, live region, P/G/R shortcuts, precise retry and auto-return OK",flush=True)
    with demo(900,800) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N133")
        buttons=t.locator('[data-bpm] button')
        expect(buttons.first).to_be_visible()
        initial=float(t.locator('[data-bpm]').nth(3).get_attribute('data-bpm'))
        buttons.first.click()
        expect(p.locator('.record-btn.recording')).to_be_visible(timeout=20000)
        expect(t).to_have_attribute('data-tool','N133',timeout=19000)
        row=a.takes()[0]
        assert abs(row['cond']['tempo']*initial-initial+15)<.01,row
        expect(t).to_contain_text("박자 보류")
        print("N133 resynthesized selected slower tempo and held uncalibrated recording OK",flush=True)
if __name__ == '__main__':
    review()
