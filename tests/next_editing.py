"""Edits, punches and exports on synthetic tracks. Source PCM stays local and immutable."""
import csv
import wave
import json
from next_review import seed
from next_research import select
from next_lessons import local
from next_plan import wait_record
from next_driver import demo,expect

def audio(a):
    seed(a,interval=2)
    p=a.p
    p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        const index=tx.objectStore('index')
        const item=index.get('four-notes-5')
        item.onsuccess=()=>{
          const take=item.result
          take.conditions.a4=432
          take.conditions.criteria={mode:'both',cents:50,entry:100,length:140,
            rangeTempo:.5,expression:[{type:'turn',range:[5.4,5.8]}]}
          index.put(take,take.id)
        }
        const table=tx.objectStore('audio')
        for (const id of ['four-notes-4','four-notes-5']){
          const q=table.get(id)
          q.onsuccess=()=>{
            const s=q.result, t=s.student, offset=id.endsWith('4')?.07:0
            s.lyrics.cues[1].text='さ'
            t.diction=s.lyrics.cues.map(({t},i)=>({phones:i===1?'s':'a',consonant:t-.12+offset,vowel:t+offset,coda:t+1.42+offset,evidence:.92}))
            for(const [begin,hz] of [[2.08,7500],[3.91,1200]]){
              for(let j=0;j<7;j++){
                const at=begin+j*.016
                t.frames.push({...t.frames[0],t:at,hz:0,clarity:0,confidence:0})
                const start=Math.round(at*44100)
                for(let k=0;k<706;k++)t.samples[start+k]=.15*Math.sin(2*Math.PI*hz*k/44100)
              }
            }
            t.frames.sort((a,b)=>a.t-b.t)
            s.backing=Float32Array.from({length:t.samples.length},(_,i)=> (i>3*44100&&i<3.5*44100?.8:.075)*Math.sin(i*2*Math.PI*93/44100))
            table.put(s,id)
          }
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""")
    p.reload()
    p.locator(".studio").wait_for()
    a.button('레슨 기록').click()
    p.locator("article.record").first.get_by_role("button",name="열기",exact=True).click()
    expect(p.locator("article.record")).to_have_count(0)

def original(p):
    return p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const q=db.transaction('audio').objectStore('audio').get('four-notes-5')
        const v=await new Promise(r=>q.onsuccess=()=>r(q.result))
        db.close()
        return [v.guide.samples,v.student.samples,v.backing].map(x=>[x.length,x.reduce((a,b,i)=>a+i*b,0)]).concat([v.student.frames.map(x=>x.hz)])
    }""")

def cuts():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        src=original(p)
        a.open('N086')
        traces=t.locator('.comp-stack svg path')
        expect(traces).to_have_count(2)
        expect(traces.first).to_have_attribute('stroke','#14564b')
        a.button('시도 1 넣기').click()
        select(a,6,7.8)
        expect(t.get_by_label("편집 시작")).to_have_value("6")
        a.field("교차 길이",40)
        a.field("경계 앞 비율",25)
        a.field("들어볼 양쪽 여유",.42)
        a.button("시도 2 넣기").click()
        pieces=t.locator('.comp-cut')
        expect(pieces).to_have_count(3)
        a.field("교체 지점 (초)",6.23)
        a.textbutton("경계만").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        with p.expect_download() as dl:a.textbutton("조합 출처표").click()
        rows=list(csv.DictReader(dl.value.path().read_text(encoding='utf-8-sig').splitlines()))
        assert len(rows)==3 and rows[1]["from_s"]==rows[0]["to_s"]=="6.23" and rows[1]["fade_left_limit_ms"]=="10" and rows[1]["fade_right_limit_ms"]=="30",rows
        a.shot("comp-edges")
        pieces.nth(1).get_by_role("button",name="이 조각만 복원").click()
        expect(pieces).to_have_count(1)
        a.button("편집 취소").click()
        expect(pieces).to_have_count(3)
        with p.expect_download() as dl:a.button("편집본 WAV").click()
        with wave.open(str(dl.value.path())) as f:assert f.getnframes()==44100*11
        comp=local(p)['comps'][0]
        assert comp['fade']=={'ms':40,'balance':25,'margin':.42}
        print("N086 selected interval, crossfade, adjacent cuts, CSV, one piece restore, undo and 11s export OK",flush=True)
        a.open("N087")
        select(a,2.2,3.8)
        expect(t).to_contain_text('さ · 자음')
        a.button("앞 지점 선택").click()
        expect(t.get_by_label('교체 시각 (초)')).to_have_value('2.055')
        a.shot("before-consonant")
        wait_record(a,'두 박 전부터','기존 조합에 이 구간만')
        saved=next(x for x in local(p)["entries"] if x["tool"]=="N087")
        assert saved["values"][:2]==[2.2,3.8] and abs(saved['values'][2]-2.055)<.0001 and abs(saved['range'][0]-2.055)<.002,saved
        a.textbutton("기존 조합에 이 구간만").click()
        expect(a.button('▶ A+B')).to_be_visible()
        out=local(p)["comps"][0]
        assert len(out["cuts"])==5 and out["fade"]==comp["fade"]
        assert out["cuts"][-2:]==comp["cuts"][-2:] and out['cuts'][1]['take']==saved['take']
        a.button("이번 교체 취소").click()
        assert local(p)["comps"][0]==comp
        assert original(p)==src
        print("N087 120ms consonant, separate cut and request, preserved unrelated edits, undo and intact original OK",flush=True)

def listen_edits():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        src=original(p)
        a.open("N088")
        note=t.get_by_label('목표음 · A4 432 Hz')
        note.select_option(index=1)
        expect(t).to_contain_text('+40 ct')
        mark=t.get_by_label('보호 · A05 · こぶし')
        expect(mark).to_be_checked()
        a.button("▶ B 50%").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.button('25%').click()
        expect(t.locator('.tool-stop')).to_have_count(0)
        expect(t).to_contain_text('+20 ct')
        a.button("청취 조건 기록").click()
        entry=next(e for e in local(p)['entries'] if e['tool']=='N088')
        assert entry['values']==[25,0,432] and [2.7,2.9] in json.loads(entry['data'])['protectedRanges'],entry
        a.button('0%').click()
        expect(t).to_contain_text("이동 없음")
        a.button('100%').click()
        expect(t).to_contain_text('음색이 달라질')
        expect(t).to_contain_text('+80 ct')
        mark.uncheck()
        a.field('목표에서 추가 이동',15)
        expect(t).to_contain_text('+95 ct')
        note.select_option(index=2)
        expect(mark).to_have_count(0)
        note.select_option(index=1)
        expect(mark).to_be_checked()
        a.shot('protected-expression')
        assert original(p)==src
        print("N088 saved A4, alternate-tempo ornament, 0/25/50/100%, offset, log and range reset OK",flush=True)
        a.open("N089")
        select(a,1.9,3.99)
        pairs=t.locator('.tool-line').filter(has_text="さ ·")
        expect(pairs).to_have_count(3)
        one=pairs.first
        end=pairs.last
        expect(one).to_contain_text('+70 ms → +35 ms')
        one.locator("select").select_option("keep")
        end.locator("select").select_option("lock")
        a.field('정렬 강도',25)
        expect(one).to_contain_text('+70 ms → +70 ms')
        expect(pairs.nth(1)).to_contain_text('+70 ms → +52.5 ms')
        expect(end).to_contain_text('+70 ms → 0 ms')
        a.button("▶ A+B′").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        a.shot('ending-only')
        a.field("B (s)",2.6)
        a.field("A (s)",1.92)
        a.button("+ B → A").click()
        a.field("정렬 강도",100)
        expect(t).to_contain_text("뒤집혔습니다")
        expect(a.button("▶ A+B′")).to_be_disabled()
        expect(a.button("▶ A+B")).to_be_enabled()
        a.button("직접 찍은 점 삭제").click()
        expect(a.button("▶ A+B′")).to_be_enabled()
        assert original(p)==src
        print("N089 independent vowel, intentional entry and coda, crossed pairs guarded and removable OK",flush=True)

def mix_checks():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        src=original(p)
        a.open("N090")
        expect(t).to_contain_text("감소할 구간 2 / 2")
        a.button("▶ Δ 차이만").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.field('감소 (dB)',9)
        expect(t.locator('.tool-stop')).to_have_count(0)
        t.get_by_label('줄일 후보').select_option('ess')
        expect(t).to_contain_text("감소할 구간 1 / 2")
        t.locator(".tool-line").filter(has_text="さ · 모두 보호").get_by_role("button").filter(has_text="Δ").click()
        t.get_by_label('さ · 모두 보호').check()
        expect(t.get_by_label("치찰음 보호")).to_be_checked()
        expect(t).to_contain_text('원음 유지')
        expect(a.button("▶ Δ 차이만")).to_have_count(0)
        t.get_by_label('줄일 후보').select_option('both')
        expect(t.get_by_label("숨 보호")).to_be_checked()
        expect(t).to_contain_text("감소할 구간 0 / 2")
        t.get_by_label("숨 보호").uncheck()
        expect(t).to_contain_text("감소할 구간 1 / 2")
        expect(t.get_by_label("숨 보호")).not_to_be_checked()
        a.button("▶ 청취본").click()
        a.shot("de-ess")
        assert original(p)==src
        print("N090 difference per candidate, keep all, breath only and unchanged original OK",flush=True)
        a.open("N091")
        a.field("내 보컬 %",100)
        a.field("반주 %",0)
        expect(t).not_to_contain_text('묻힐 수 있는 순간')
        expect(t.get_by_role("img",name="RMS / peak")).to_have_count(1)
        expect(t.get_by_role("img",name="Voice − backing")).to_have_count(0)
        a.textbutton("전체 믹스").click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.field("반주 %",100)
        expect(t.locator('.tool-stop')).to_have_count(0)
        expect(t.get_by_role("img",name="Voice − backing")).to_have_count(1)
        buried=t.locator(".tool-line").filter(has_text="묻힐 수 있는 순간")
        expect(buried).to_contain_text("さ")
        expect(buried).to_contain_text("Δ -16.")
        expect(buried).to_contain_text("00:03.")
        buried.get_by_role('button').filter(has_text="보컬만").click()
        expect(t.locator('.tool-line button').filter(has_text="■")).to_have_count(1)
        a.field("반주 %",200)
        expect(buried).to_contain_text("Δ -22.")
        t.get_by_label("가이드 포함").check()
        a.shot('check-mix')
        with p.expect_download() as dl:a.button('↓ WAV').click()
        with wave.open(str(dl.value.path())) as f:
            assert f.getnframes()==44100*11
            x=memoryview(f.readframes(f.getnframes())).cast('h')
            assert max(map(abs,x))>=32765 and max(map(abs,x[44100:88200]))<15000
        assert original(p)==src
        print("N091 contrast, no bed, clipping protection, timing, previews, 11s WAV OK",flush=True)

def loop_clock():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        a.open("N092")
        a.field("BPM",137)
        a.field("한 마디 박 수",4)
        a.field("반복 청취",20)
        a.field("반주 %",38)
        a.field("이전 층 (%)",42)
        p.evaluate("""()=>{
          window.bars=[]
          const proto=AudioBufferSourceNode.prototype, start=proto.start,stop=proto.stop
          proto.start=function(when,...other){
            if(this.loop && this.buffer)window.bars.push({ctx:this.context,src:this,when,n:this.buffer.length})
            return start.call(this,when,...other)
          }
          proto.stop=function(when){
            const entry=window.bars.find(x=>x.src===this)
            if(entry&&!entry.end) entry.end=when
            return stop.call(this,when)
          }
        }""")
        bar=round(44100*240/137)
        a.button("▶ ×20").click()
        p.wait_for_function("()=>window.bars[0]?.end")
        assert p.evaluate("()=>window.bars.map(x=>[x.n,Math.round((x.end-x.when)*44100)])")==[[bar,bar*20]]
        expect(t.locator('.tool-stop')).to_be_visible()
        a.field("반복 청취",4)
        expect(t.locator('.tool-stop')).to_have_count(0)
        assert len(a.takes())==6
        a.textbutton("다음 마디에 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        p.wait_for_function("()=>{const x=window.bars[1];return x?.end&&x.ctx.currentTime>x.when+x.n/44100+.55}")
        assert p.evaluate("()=>Math.round(44100*(window.bars[1].end-window.bars[1].when))")==bar*2
        a.button('녹음 중지').click()
        expect(t).to_contain_text("중간에 끝낸 녹음은",timeout=18000)
        expect(t).to_contain_text('사용 중인 층 0')
        expect(a.button('마지막 층만 취소')).to_be_disabled()
        expect(t.get_by_label('반주 %')).to_have_value('38')
        expect(t.get_by_label('이전 층 (%)')).to_have_value('42')
        a.shot("interrupted-bar")
        assert len(a.takes())==7
        t.get_by_label('다음 층').select_option(label='화음')
        wait_record(a,"다음 마디에 녹음","▶ 화음 #1")
        assert len(a.takes())==8
        with p.expect_download() as dl:a.button('↓ WAV').click()
        with wave.open(str(dl.value.path())) as f:assert f.getnframes()==bar
        a.button("마지막 층만 취소").click()
        expect(t).to_contain_text('사용 중인 층 0')
        assert len(a.takes())==8
        print("N092 137 BPM x20 exact Web Audio schedule, partial stop, levels restored, one full layer and undo OK",flush=True)

if __name__=="__main__":
    cuts()
    listen_edits()
    mix_checks()
    loop_clock()
