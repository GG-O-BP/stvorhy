"""Interrupted automatic load, offline copies and unavailable media. Simulated local set."""
from next_driver import demo, expect
from next_editing import audio


def start(a):
    audio(a)
    p=a.p
    p.evaluate("""()=>{
      const key='stvorhy-coach-v1/내 연습'
      const b=JSON.parse(localStorage.getItem(key)||'{}')
      b.sets=[5,4].map((id,i)=>({id:'piece'+id,name:'Piece '+id,cue:'',take:'four-notes-'+id,range:[0,i?3:1.1],manual:!i,pause:0}))
      b.pedal='KeyP'
      localStorage.setItem(key,JSON.stringify(b))
    }""")
    p.reload()
    p.locator('.studio').wait_for()
    a.open("N109")
    expect(a.tool).to_contain_text('2/2 · 원본')


def rehearsal():
    with demo(360,800) as a:
        start(a)
        p,t=a.p,a.tool
        check=a.textbutton("누른 뒤 발판")
        check.focus()
        p.keyboard.press("p")
        expect(check).to_contain_text("✓ KeyP")
        p.keyboard.press("Tab")
        expect(check).not_to_be_focused()
        a.button("공연 묶음 기기에 보관").click()
        expect(t).to_contain_text("2/2 · 사본")
        stage=p.get_by_role("region",name="공연 세트")
        a.button("무대 열기 #1").click()
        expect(stage).to_be_visible()
        p.evaluate("""()=>{
          const get=IDBObjectStore.prototype.get
          window.stopped=0
          IDBObjectStore.prototype.get=function(k){
            const q=get.call(this,k)
            if(this.name==='audio'&&k==='four-notes-4'&&!stopped){
              q.addEventListener('success',()=>{
                window.stopped++
                window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',code:'KeyS',cancelable:true,bubbles:true}))
              })
            }
            return q
          }
        }""")
        a.button("무대 재생").click()
        p.wait_for_function('stopped===1',timeout=4500)
        p.wait_for_timeout(180)
        expect(stage).to_contain_text("1 / 2")
        expect(a.button("무대 재생")).to_be_visible()
        a.button("세트 종료").click()
        expect(t).to_contain_text("2/2 · 원본")
        # Simulate a missing recording and a changed source lyric without touching the copies.
        p.evaluate("""async()=>{
          const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
          const tx=db.transaction('audio','readwrite'),audio=tx.objectStore('audio')
          audio.delete('four-notes-4')
          const q=audio.get('four-notes-5')
          q.onsuccess=()=>{const x=q.result;x.lyrics.cues[0].text='お';audio.put(x,'four-notes-5')}
          await new Promise(r=>tx.oncomplete=r)
          db.close()
        }""")
        a.button("다시 점검").click()
        expect(t).to_contain_text("1/2 · 원본")
        expect(t).to_contain_text("2/2 · 사본")
        expect(t).to_contain_text("녹음 파일 없음")
        expect(t).to_contain_text("사본 가사 버전 다름")
        expect(a.button("공연 묶음 기기에 보관")).to_be_disabled()
        a.textbutton("사본 끝 #2").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.shot("stage-missing-source")
        a.button("무대 열기 #1").click()
        a.button("무대 재생").click()
        expect(a.button("무대 일시 정지")).to_be_visible()
        expect(a.button("무대 재생")).to_be_visible(timeout=4200)
        p.wait_for_timeout(350)
        expect(stage).to_contain_text("1 / 2")
        a.button("세트 종료").click()
        a.button("사본으로 무대 열기").click()
        a.button("무대 재생").click()
        expect(stage).to_contain_text("2 / 2",timeout=4000)
        expect(a.button("무대 일시 정지")).to_be_visible()
        p.keyboard.press('s')
        a.button("세트 종료").click()
        expect(t).to_contain_text("2/2 · 사본")
        a.button('공연 사본만 지우기').click()
        expect(t).to_contain_text("0/2 · 사본")
        assert len(a.takes())==6
        print("N109 N111 pedal, stop during auto-load, missing original, changed lyrics and independent copy OK")


if __name__=='__main__': rehearsal()
