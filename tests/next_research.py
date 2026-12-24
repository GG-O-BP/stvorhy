"""A deterministic local song with an octave ambiguity, a confidence gap and a vowel."""
import csv
import json
from next_driver import demo, expect
from next_lessons import local
from next_review import seed

def recording(a):
    seed(a)
    p=a.p
    p.evaluate("""async()=>{
      const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
      const tx=db.transaction(['audio','index'],'readwrite')
      for(const id of ['four-notes-4','four-notes-5']){
        const source=tx.objectStore("audio"),read=source.get(id)
        read.onsuccess=()=>{
          const x=read.result
          const f=[440,523.25,220,329.63]
          x.lyrics={language:"ja",cues:Array.from("あいうえ",(text,i)=>({t:.2+3*i,text,marks:[.2+3*i]}))}
          for (const t of [x.student,x.guide]){
            for(const [i,q] of t.frames.entries()){
              const j=Math.floor(i/100)
              q.hz=t===x.guide&&j===0?220:f[j]
              q.peak=-8
              q.level=-20
              if(i%100===0){
                const n=Math.round(44100*q.t)
                for(let k=0;k<Math.round(1.6*44100);k++){
                  const phase=2*Math.PI*q.hz*k/44100
                  t.samples[n+k]=.13*Math.sin(phase)+.09*Math.sin(phase*2)+.065*Math.sin(phase*3)+.09*Math.sin(phase*5)+.025*Math.sin(phase*7)
                }
              }
            }
          }
          x.student.originalEngine="preview"
          x.student.engine="local"
          x.student.originalFrames=x.student.frames.map(q=>({...q,confidence:.65}))
          if(id==="four-notes-4")x.student.frames[22].leak=true
          x.student.frames[18].confidence=undefined
          x.lyrics.cues[0].breath="slow"
          source.put(x,id)
        }
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
      db.close()
    }""")
    p.reload()
    p.locator('.studio').wait_for()
    a.button('레슨 기록').click()
    p.locator("article.record").first.get_by_role("button",name="열기",exact=True).click()
    expect(p.locator("article.record")).to_have_count(0)

def select(a,x,y):
    p,t=a.p,a.tool
    block=t.locator(".tool-range details")
    if not block.evaluate("d=>d.open"):block.locator("summary").click()
    if float(block.get_by_label("끝 (초)").input_value())<=x:
        a.field("끝 (초)",y)
    a.field("시작 (초)",x)
    a.field("끝 (초)",y)
    if block.evaluate("d=>d.open"):block.locator("summary").click()

def detection():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        recording(a)
        a.open("N063")
        rates=t.locator("[data-rate]")
        expect(rates).to_have_count(2)
        expect(rates.first).to_contain_text("4741/5068")
        a.textbutton("합성 신호 여섯").click()
        expect(rates).to_have_count(8)
        picker=t.get_by_label("time_s,hz",exact=True)
        expect(picker).to_be_disabled()
        t.get_by_label("사용 허락").check()
        path=a.folder/"annotations.tsv"
        path.write_text("time_s\thz\n0\t0\n0.2\t220\n0.216\t440\n0.232\t0\n0.248\t")
        picker.set_input_files(str(path))
        expect(rates).to_have_count(9)
        rates.last.locator("summary").click()
        for term in ["무성에서 오검출 1/2","옥타브 오류 1/2","음정 일치 1/2","정답 없음 · 제외 1"]:
            expect(rates.last).to_contain_text(term)
        a.shot("detector-benchmark")
        t.get_by_label("사용 허락").uncheck()
        expect(rates).to_have_count(8)
        print("N063 independent references, six probes, blank label, octave and false positive OK",flush=True)
        a.open("N064")
        expect(t).to_contain_text("높이 ×")
        expect(t).to_contain_text("음이름 ✓")
        expect(t).to_contain_text("220.0 Hz A3")
        expect(t).to_contain_text("440.0 Hz A4")
        a.button("▶ ½×").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        t.locator("summary").filter(has_text="검토 후").click()
        a.button("내 소리 -1 oct").click()
        expect(t.locator(".next-match")).to_contain_text("220.0 Hz A3")
        a.shot("octave-check")
        a.textbutton("이 후보만 내보내기").click()
        expect(t).to_have_attribute("data-tool","N065")
        with p.expect_download() as dl:a.textbutton("선택 구간 저장").click()
        with dl.value.path().open(encoding="utf-8-sig") as f:
            rows=list(csv.DictReader(f))
        row=rows[0]
        assert row["candidate_hz"]=="440" and row["reviewed_hz"]=="220" and row["original_engine"]=="preview"
        assert row["original_confidence_native"]=="0.65" and row["engine"]=="local" and float(row["selection_start_s"])==.2
        assert rows[18]["confidence_native"]=="" and json.loads(row["edit_history"])[0]["action"]=="내 옥타브"
        a.open("N064")
        a.textbutton("마지막 수정 취소").click()
        expect(t.locator(".next-match")).to_have_count(0)
        expect(t).to_contain_text("440.0 Hz A4")
        print("N064 original, half and double spectra, scoped correction and undo. N065 raw vs reviewed CSV OK",flush=True)

def compare():
    with demo() as a:
        p,t=a.p,a.tool
        recording(a)
        a.open("N066")
        expect(a.button("내 녹음 측정")).to_be_disabled()
        a.button("안정된 1초 찾기").click()
        preview=t.get_by_role("button").filter(has_text="▶ 후보")
        expect(preview).to_have_count(1)
        preview.click()
        expect(a.button("내 녹음 측정")).to_be_disabled()
        a.button("이 1초 선택").click()
        expect(a.button("내 녹음 측정")).to_be_enabled()
        start=t.get_by_label("시작 (초)")
        end=t.get_by_label("끝 (초)")
        assert abs(float(start.input_value())-6.2)<.02 and abs(float(end.input_value())-7.2)<.02
        select(a,6.25,7.75)
        a.button("내 녹음 측정").click()
        save=a.button("측정 결과 저장")
        expect(save).to_be_visible(timeout=30000)
        save.click()
        saved=next(e for e in local(p)["entries"] if e["tool"]=="N066")
        data=json.loads(saved["data"])
        assert data["samples"]==66150 and data["methodA"]["pulses"]>260 and data["methodB"]["pulses"]>260,data
        assert data["versions"]["methodA"] and data["versions"]["methodB"] and data["margins"]=={"jitter":.01,"shimmer":.1}
        expect(t).to_contain_text("Δ S "+format(data["shimmer"],"+.5f")+" %p")
        a.shot("same-pcm")
        select(a,3.25,4.65)
        expect(save).to_have_count(0)
        a.button("내 녹음 측정").click()
        expect(save).to_be_visible(timeout=30000)
        save.click()
        held=json.loads(next(e["data"] for e in local(p)["entries"] if e["tool"]=="N066"))
        assert held["methodA"]["held"] and held.get("pass") is None
        assert held["reason"]=="pitch",held
        expect(t).to_contain_text("분석 범위 70~400 Hz")
        a.button("안정된 1초 찾기").click()
        expect(t).to_contain_text("후보를 찾지 못했습니다")
        for name,n in [("합성 기준음",2),("실제 가창",5)]:
            details=t.locator("details").filter(has=t.page.locator("summary").filter(has_text=name)).first
            details.locator("summary").first.click()
            expect(details.locator(".tool-line")).to_have_count(n)
            expect(details.get_by_role("button").filter(has_text="▶ 측정 구간")).to_have_count(n,timeout=12000)
        expect(details.get_by_role("status")).to_contain_text("보류 5")
        a.button("처음 찾은 1초").click()
        expect(details.get_by_role("status")).to_contain_text("허용차 이내 1 · 초과 4 · 보류 0")
        expect(details.get_by_role("table",name="같은 구간의 주기와 진폭")).to_have_count(5)
        marked=details.locator('.pulse-delta[data-over=true]')
        expect(marked).to_have_count(4)
        assert all("Shimmer" in s and "초과" in s for s in marked.all_text_contents())
        p.set_viewport_size(dict(width=320,height=640))
        marked.first.scroll_into_view_if_needed()
        assert details.locator("table").evaluate_all("ts=>ts.every(t=>t.scrollWidth<=t.clientWidth+1&&t.getBoundingClientRect().right<=innerWidth)")
        a.shot("shimmer-table")
        p.set_viewport_size(dict(width=390,height=844))
        play=details.get_by_role("button").filter(has_text="▶ 측정 구간").first
        play.click()
        expect(details.get_by_role("button").filter(has_text="■ 측정 구간")).to_have_count(1)
        a.shot("steady-contrast")
        a.button("가운데 1.5초").click()
        expect(details.get_by_role("status")).to_contain_text("보류 5")
        print("N066 dual WASM reports, matched PCM length, high F0 held, real and synthetic cases distinct OK",flush=True)
        a.open("E07")
        select(a,3.25,4.65)
        t.get_by_label("비브라토와 거친 발성이 없는 지속 모음").check()
        expect(t).to_contain_text("분석 범위 70~400 Hz",timeout=15000)
        select(a,6.25,7.75)
        expect(t).to_contain_text("Jitter",timeout=15000)
        a.open("N067")
        select(a,3.25,4.65)
        a.textbutton("짧은 구간 분석").click()
        chart=t.locator('svg[aria-label="F1 F2 Hz"]')
        expect(chart).to_be_visible(timeout=16000)
        expect(t.locator("[aria-live=polite]")).not_to_contain_text("후보 중앙값")
        expect(chart.locator("rect:not([fill='#c15b17'])")).to_have_count(0)
        select(a,6.25,7.75)
        a.textbutton("짧은 구간 분석").click()
        expect(chart).to_be_visible(timeout=16000)
        options=t.locator("button[aria-pressed]").filter(has_text="Hz ·")
        expect(options).to_have_count(6)
        options.first.click()
        a.button("수동 선택 기록").click()
        manual=next(e for e in local(p)["entries"] if e["tool"]=="N067")
        assert manual["value"]==5100 and manual["values"][0]==20 and 6.96<manual["values"][3]<7.04,manual
        a.shot("formants")
        t.locator("input[type=range]").press("ArrowRight")
        expect(a.button("수동 선택 기록")).to_have_count(0)
        a.field("분석 상한",5200)
        expect(chart).to_have_count(0)
        print("N067 six options, high pitch withheld, manual selected time, window change clears stale data OK",flush=True)

def layers():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        recording(a)
        before=a.takes()
        a.open('N068')
        a.textbutton('A4 · -20 dBFS · ×1').click()
        expect(t.locator('.next-match')).to_contain_text('한 사례')
        expect(t.locator('.tool-line').last).to_contain_text('あ')
        a.textbutton('A3 · -20 dBFS · ×2').click()
        expect(t.locator('.next-match')).to_contain_text('분포 P10 · P50 · P90')
        clips=t.locator('.tool-line').filter(has_text='Four notes')
        expect(clips).to_have_count(2)
        expect(clips.first).to_contain_text('う')
        clips.first.locator('button').click()
        expect(t.locator('.tool-stop')).to_be_visible()
        a.shot('range-map')
        print('N068 leakage omitted, same-input single and distribution, vowel and original preview OK',flush=True)
        a.open('N069')
        select(a,.2,7.8)
        images=t.locator('canvas[aria-label^="FFT "]')
        expect(images).to_have_count(2)
        lines=t.locator('[data-time-marker]')
        expect(lines).to_have_count(2)
        def xs():
            return lines.evaluate_all('els=>els.map(el=>el.getBoundingClientRect().left)')
        width=images.last.bounding_box()['width']
        images.last.click(position={'x':round(width/4),'y':28})
        seek=t.get_by_label('두 창 재생 시작점')
        assert abs(float(seek.input_value())-1.9)<.08
        case=xs()
        assert abs(case[0]-case[1])<1,case
        def fingerprints():
            return images.evaluate_all("""els=>els.map(el=>{
              const d=el.getContext('2d').getImageData(0,0,540,150).data
              return d.reduce((n,x,i)=>n+(i%4===1?x:0),0)
            })""")
        original=fingerprints()
        assert min(original)>29*540*150
        a.textbutton("두 창 함께 듣기").click()
        expect(a.button("■ 두 창 함께 듣기")).to_be_visible()
        a.button('512 · 주파수 확대').click()
        p.wait_for_timeout(220)
        expect(a.button("■ 두 창 함께 듣기")).to_be_visible()
        expect(t.get_by_label("512 · Hz ↑")).to_have_value("4000")
        after=fingerprints()
        assert after[0]!=original[0] and after[1]==original[1],(original,after)
        current=xs()
        assert abs(current[0]-current[1])<1 and current[0]>case[0]+4,(case,current)
        a.shot('fft-cursor')
        t.get_by_label("가이드 보기").check()
        expect(t.locator('.tool-stop')).to_have_count(0)
        print('N069 both windows share time, seek, ongoing playback and isolated zoom OK',flush=True)
        a.open('N070')
        t.get_by_role('button',name='い',exact=True).click()
        expect(t.get_by_label('F0 (Hz)')).to_have_value("170")
        expect(t.get_by_label('F2 (Hz)')).to_have_value("2300")
        a.button("B → A").click()
        a.button("お").click()
        a.field("F0 (Hz)",215)
        a.field("dB/oct",9)
        expect(t).to_contain_text('B · 215 / 490 / 900 Hz · 9 dB/oct')
        for key in ['A','B']:
            a.button("▶ "+key).click()
            expect(t.locator('.tool-stop')).to_be_visible()
        a.button("↶ A").click()
        expect(t).to_contain_text('B · 170 / 330 / 2300 Hz · 6 dB/oct')
        assert a.takes()==before
        a.shot('vowel-ab')
        print('N070 vowel formants at same F0, anchor pitch, tilt and recall, no extra recording OK',flush=True)

def tiers():
    with demo() as a:
        p,t=a.p,a.tool
        recording(a)
        a.open("E03")
        select(a,.21,1.32)
        t.get_by_label("기법 이름").fill("accent")
        a.button("+ 예시").click()
        expect(t).to_contain_text("accent")
        a.open("N071")
        select(a,.21,1.32)
        add=t.locator(".fields + button").first
        t.get_by_label("평가자·층 이름").fill("Review")
        for text in ["hold","release"]:
            t.get_by_label("현재 구간 주석").fill(text)
            add.click()
        expect(t).to_contain_text("같은 이름을 분리 1")
        a.button("모라·음표·기법·숨표 불러오기").click()
        pending=t.locator(".next-match")
        for term in ["Technique","Breath A","Mora","Notes"]:
            pending.get_by_label(term).check()
        expect(pending).to_contain_text("accent")
        a.button("선택 층 합치기").click()
        a.button("개인 메모 검토").click()
        pending.get_by_label("개인 메모").check()
        a.button("선택 층 합치기").click()
        expect(t.get_by_label("개인 메모")).not_to_be_checked()
        for key in ["Review · ","Review (2)","Technique","Mora"]:
            t.get_by_label(key).check()
        with p.expect_download() as dl:
            a.button("↓ TextGrid · 4").click()
        content=dl.value.path().read_text(encoding='utf-8-sig')
        for word in ["hold","release","Review (2)","Mora","accent"]:
            assert word in content,content
        for word in ["last note","notes","slow","개인 메모","privateGoal"]:
            assert word not in content,content
        path=a.folder/"teacher.TextGrid"
        path.write_text(content)
        t.locator("input[type=file]").set_input_files(path)
        expect(pending).to_contain_text("accent")
        for item in pending.get_by_role("checkbox").all():item.check()
        a.shot("tier-select")
        a.button("선택 층 합치기").click()
        expect(t).to_contain_text("중복 4")
        merged=local(p)["grids"][0]["grid"]["tiers"]
        assert [x["items"][0]["text"] for x in merged if x["name"].startswith("Review")]==["hold","release"]
        assert any(x["items"][0]["text"]=="last note" for x in merged if x["name"]=="개인 메모")
        print("N071 local personal note, parallel reviewer layers, accepted technique, limited selection round trip OK",flush=True)

if __name__=="__main__":
    detection()
    compare()
    layers()
    tiers()
