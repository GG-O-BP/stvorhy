"""Song search and keys, using generated tones and a temporary browser database."""
from next_driver import demo, expect
from next_lessons import local
from next_plan import wait_record


def library(a):
    p,t=a.p,a.tool
    a.open("N023")
    expect(t).to_contain_text("12 / 12")
    p.evaluate("""async()=>{
      const db=await new Promise(r=>{const q=indexedDB.open('stvorhy-library');q.onsuccess=()=>r(q.result)})
      const tx=db.transaction(['songs','tracks'],'readwrite')
      for(let index=0;index<3;index++){
        const id='s'+index,duration=8,profile=index===2?'other':'내 연습'
        const scale=[[.4,1.4,55],[1.6,1.9,65],[1.95,index===1?7.95:2.45,74]]
        const note=t=>scale.find(([a,b])=>a<=t&&t<b)?.[2]
        const hz=t=>note(t)?440*Math.pow(2,(note(t)-69)/12):0
        const pcm=Float32Array.from({length:44100*duration},(_,j)=>Math.sin(2*Math.PI*j*hz(j/44100)/44100)*.1)
        const frames=Array.from({length:500},(_,i)=>({t:i*.016,hz:hz(i*.016),level:-20,peak:-16,clarity:1,confidence:1,ring:0,air:0,center:0}))
        tx.objectStore('songs').put({id,uid:'tone-'+id,profile,updated:12-index,name:['소리','long','secret'][index],kind:'연습',
          duration,hasGuide:true,hasBacking:true,offset:0,mix:{guide:.6,backing:.2},bedName:'track',key:0,tempo:1,
          lyrics:index===1?undefined:{language:'ja',cues:[{t:.4,text:'あ'},{t:1.6,text:'い'},{t:1.95,text:'お'}]}})
        tx.objectStore('tracks').put({guide:{start:0,samples:new Blob([pcm]),frames},backing:new Blob([pcm])},id)
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject});db.close()
    }""")
    a.open("N023")
    expect(t).to_contain_text("14 / 14")


def open_library(a):
    a.open("N023")
    a.tool.locator(".tool-line").filter(has_text="소리").get_by_text("열어 연습").click()
    expect(a.tool.locator(".jp-focus")).to_be_visible()


def search():
    with demo(360) as a:
        t,p=a.tool,a.p
        library(a)
        text=t.get_by_label("제목·별칭·독음·가사·번호")
        rows=t.locator(".tool-line")
        text.fill("secret")
        expect(rows).to_have_count(0)
        text.fill("스토푸리")
        expect(rows).to_have_count(12)
        text.fill("ㅅㅋㅅㅋ")
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text("スキスキ星人")
        text.fill("kimini")
        match=rows.filter(has_text="スキスキ星人")
        expect(match).to_contain_text("00:01.73")
        match.get_by_role("button").first.click()
        expect(t.locator(".tool-stop")).to_contain_text("スキスキ星人")
        a.shot("jp-kana-hit")
        match.get_by_text("열어 연습").click()
        expect(t.locator(".jp-focus")).to_be_visible()
        expect(t.locator(".jp-focus")).to_contain_text("き 모라")
        expect(t.locator(".tool-stop")).to_have_count(0)
        a.open("N023")
        text.fill("")
        expect(t).to_contain_text("14 / 14")
        t.get_by_text("별칭이나 노래방 번호 추가").click()
        t.locator('select').first.select_option('s0')
        for kind,v in [('연습실 1','80008'),('B호실','66555'),('','12085'),('alias','예비')]:
            t.get_by_label("종류").select_option("alias" if kind=="alias" else "number")
            if kind!="alias":
                t.get_by_label("반주기 이름 · 선택").fill(kind)
            t.get_by_label("별칭 또는 번호").fill(v)
            t.get_by_role("button",name="+ "+("별칭" if kind=="alias" else kind or "번호"),exact=True).click()
        for s in ["연습실 1 80008","B호실 66555","12085","ㅇㅂ","ㅅㄹ","イオ"]:
            text.fill(s)
            expect(rows.filter(has_text="소리")).to_have_count(1)
        hit=rows.filter(has_text="소리")
        expect(hit).to_contain_text('00:01.60')
        p.evaluate("""()=>{window.durations=[];const start=AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start=function(...args){window.durations.push(this.buffer.duration);return start.apply(this,args)}}""")
        hit.get_by_role("button").filter(has_text="00:01.60").click()
        expect(t.locator(".tool-stop")).to_contain_text("소리")
        assert abs(p.evaluate("durations.at(-1)")-6.4)<.001
        hit.get_by_text("열어 연습").click()
        expect(t.locator(".jp-focus")).to_contain_text("い")
        print("N023 titles, alias, Korean initials, custom and unlabeled local IDs, artist, multi-cue and romanized hits, exact 6.4s audio and isolated profile OK",flush=True)


def compare():
    with demo() as a:
        t=a.tool
        library(a)
        a.open("N024")
        rows=t.locator(".tool-line")
        expect(rows).to_have_count(2)
        expect(rows.first).to_contain_text("소리")
        expect(rows.first).to_contain_text('기록 부족')
        expect(rows.last).to_contain_text('6.00s')
        t.get_by_label("낮은 값부터").select_option('short')
        a.shot('high-dwell')
        a.open("N027")
        expect(rows.first).to_contain_text("↗ 1")
        expect(rows.first).to_contain_text("≈ 1")
        t.get_by_label("움직임").select_option('up')
        t.get_by_label("모음").select_option('お')
        expect(rows.filter(has_text="long")).to_contain_text("모음 미확인")
        expect(rows.filter(has_text="소리")).to_contain_text("♪/s")
        a.open("N030")
        expect(t).to_contain_text("/ 14")
        a.field("도약 ≥ 반음",24)
        expect(t).to_contain_text('조건에 맞는 곡 0')
        a.button("검색 조건 풀기").click()
        expect(t).to_contain_text("14 / 14")
        t.get_by_label("모음").select_option('お')
        expect(rows.filter(has_text="long")).to_contain_text("모음 미확인")
        expect(rows.filter(has_text="소리")).to_contain_text("1 곳")
        a.shot("technique")
        print("N024 N027 N030 long vs brief high note, passages vs stays, unknown vowel and relaxed filter OK",flush=True)


def venues():
    with demo() as a:
        t,p=a.tool,a.p
        library(a)
        open_library(a)
        a.open("N028")
        a.field("사람 B ↑",60)
        a.field("사람 B ↓",52)
        expect(t).to_contain_text("공통 키가 없습니다")
        a.button('파트 교환').click()
        expect(t.get_by_label('성부 A ↓')).to_have_value("48")
        a.open("N026")
        a.field("장소와 편곡 버전","Hall A")
        a.field("반주 기준 조","D")
        a.field("이 버전의 원래 첫 음",60)
        a.field("반주기 키",3)
        a.field("미세 조율 ct",15)
        a.button("실제 시작음 저장").click()
        a.field("이 버전의 원래 첫 음",64)
        a.field("미세 조율 ct",0)
        for attempt in range(2):
            a.textbutton("현재 버전에 적용 -1 · +15 ct").click()
            expect(t).to_contain_text("현재 가이드 키 -1",timeout=18000)
            expect(t).to_contain_text("반주 -1 / +15 ct")
            expect(t.get_by_label("미세 조율 ct")).to_have_value("15")
        a.shot('venue')
        a.open("N029")
        ready=a.button("공연 가능")
        expect(ready).to_be_disabled()
        t.get_by_label("이 버전의 공연 가능 여부를 직접 확인함").check()
        ready.click()
        expect(ready).to_have_attribute('aria-pressed','true')
        a.open("N031")
        t.get_by_label('상황').select_option('2')
        a.field("배속",.8)
        t.get_by_label("간주 포함").uncheck()
        a.field("생략할 초",2)
        a.textbutton("+ 00:07").click()
        expect(t).to_contain_text("간주 생략 예정")
        a.button("방금 부름").click()
        expect(t).to_contain_text("오늘 부른 곡 · 1")
        t.get_by_text("오늘 부른 곡",exact=False).click()
        a.button("이 속도로 열기").click()
        expect(t).to_have_attribute("data-tool","N029",timeout=18000)
        expect(t).to_contain_text("0.8×")
        expect(t).to_contain_text("키·속도 변경 · 무가이드로 재확인")
        expect(a.button("반주 확정")).to_have_attribute("aria-pressed","true")
        expect(t.locator('.tool-line').filter(has_text='공연 가능')).to_have_count(1)
        a.shot('stage-recheck')
        a.open("N023")
        t.get_by_label("제목·별칭·독음·가사·번호").fill("long")
        t.locator(".tool-line").filter(has_text="long").get_by_text("열어 연습").click()
        expect(t).to_have_attribute("data-tool","N025")
        a.open("N026")
        expect(t).not_to_contain_text("Hall A")
        t.get_by_label("다른 버전의 시작음도 보기").check()
        expect(t).to_contain_text("Hall A")
        a.field("이 버전의 원래 첫 음",61)
        a.textbutton("현재 버전에 적용 +2 · +15 ct").click()
        expect(t).to_contain_text("반주 +2 / +15 ct",timeout=18000)
        print("N026 N028 N029 N031 multi-version pitch, single 15 cent adjustment, duet swap, provisional recheck and audition timing OK",flush=True)


def choices():
    with demo() as a:
        t,p=a.tool,a.p
        library(a)
        open_library(a)
        a.open("N025")
        expect(a.button('현재 키 0')).to_be_disabled()
        action=a.button('이 키 적용 -2')
        row=action.locator('..')
        fold=row.locator('summary')
        if fold.count():
            fold.click()
        row.get_by_role("button").filter(has_text="↓").first.click()
        expect(t.locator('.tool-stop')).to_contain_text("-2",timeout=18000)
        expect(a.button('현재 키 0')).to_be_disabled()
        t.locator('.tool-stop').click()
        a.shot("key-candidates")
        a.open("N032")
        a.field('편한 범위 ↓',54)
        for day in range(2):
            if day:
                p.evaluate("""()=>{
                  const key='stvorhy-coach-v1/내 연습', b=JSON.parse(localStorage[key])
                  for(const e of b.entries)e.at-=86400000
                  localStorage[key]=JSON.stringify(b)
                }""")
                p.reload()
                p.locator('.studio').wait_for()
                open_library(a)
                a.open("N032")
                expect(t.get_by_label("편한 범위 ↓")).to_have_value("54")
            for trial,k in enumerate(("+1","0") if day else ("0","+1")):
                if trial==0:
                    other="0" if day else "+1"
                    expect(a.button("● 저음 시험 "+other)).to_be_disabled()
                for label in ("저음","고음"):
                    wait_record(a,"● "+label+" 시험 "+k,"목표 음정 일치",30000)
                a.field("체감 편안함",5-2*trial)
                t.get_by_label("개인 메모").fill("private")
                a.button("체감과 음정 따로 저장").click()
                expect(a.button("● 고음 시험 "+k)).to_be_disabled()
            expect(t).to_contain_text("저장됨")
        expect(t).to_contain_text("순서의 영향이 있을 수 있습니다")
        a.shot("key-order")
        rows=[v for v in local(p)['entries'] if v['tool']=='N032']
        assert len(rows)==12 and len({e['data'] for e in rows})==1
        takes=[v for v in a.takes() if v['id'] in [e['take'] for e in rows]]
        assert len(takes)==8 and all(not x['cond']['guide'] for x in takes)
        assert len({tuple(x['cond']['range']) for x in takes})==2, takes
        print("N025 N032 key preview preserves settings. 8 recordings, two fixed windows, two orders around reload, preference bias OK",flush=True)


if __name__=='__main__':
    search()
    compare()
    venues()
    choices()
