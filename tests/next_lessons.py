"""Local-only synthetic classroom file, review, reply, and video prompt round trip."""
import json
import zipfile
from next_driver import demo, expect

def header(raw):
    size=int.from_bytes(raw[32:36],"big")
    return json.loads(raw[36:36+size])

def local(p):
    return p.evaluate("JSON.parse(localStorage['stvorhy-coach-v1/내 연습'])")

def seed(p, n=1):
    p.evaluate("""async n=>{
    const key='stvorhy-coach-v1/내 연습', b=JSON.parse(localStorage[key])
    const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
    const tx=db.transaction(['audio','index'],'readwrite')
    const created=Date.now()
    for(let j=0;j<n;j++){
      const task=b.tasks[j]
      for(let i=0;i<3;i++){
        const id='practice-'+j+'-'+i
        const duration=task.range[1], length=Math.ceil(duration*44100)
        const student={start:0,samples:Float32Array.from({length},(_,k)=>.13*Math.sin(2*Math.PI*(i+1)*220*k/44100)),frames:[]}
        const song={uid:task.source,name:task.title,kind:'트레이닝',duration,student}
        const summary={id,offset:0,profile:'내 연습',role:'수강생',low:60,high:70,title:song.name,alias:'privateAlias'+j,source:task.source,goal:'privateGoal',created:created+i*2000+j,seconds:duration,match:null,notes:[],taskId:task.id,conditions:{key:task.key+(i===2?1:0),tempo:task.tempo,gate:-50,latency:0,device:'my-private-device',a4:440,bpm:96,checked:true,range:task.range,guide:.5,backing:0,freeTime:false,intent:'따라 부르기'}}
        if(n>1) summary.observation={issues:[{kind:'rhythm',start:.22,end:.33}]}
        tx.objectStore('index').put(summary,id)
        tx.objectStore('audio').put(song,id)
      }
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
    db.close()
    }""",n)
    p.reload()
    p.locator(".studio").wait_for()

def assign(a,n=1):
    p,t=a.p,a.tool
    a.practice()
    a.open("N115")
    t.locator(".tool-range summary").click()
    a.field("시작 (초)",0.2)
    a.field("끝 (초)",2.8)
    t.get_by_label("공통 목표",exact=True).fill("촉음과 모음")
    for i in range(n):
        if i:a.button("+ 학생").click()
        t.get_by_label("내 기기용 가명",exact=True).nth(i).fill("private-student-"+str(i))
        t.get_by_label("키",exact=True).nth(i).fill(str(i))
        t.get_by_label("기준",exact=True).nth(i).fill("목표-"+str(i))
    expect(a.button("ZIP ↓")).to_be_disabled()
    t.get_by_label("포함 자료 확인").check()
    with p.expect_download() as dl:a.button("ZIP ↓").click()
    with zipfile.ZipFile(dl.value.path()) as z:
        assert len(z.namelist())==n
        for i,f in enumerate(z.namelist()):
            raw=z.read(f)
            h=header(raw)
            assert not h['entries'] and len(h['book']['tasks'])==1
            task=h['book']['tasks'][0]
            assert task["criteria"]=="목표-"+str(i) and task["key"]==i,task
            assert task["excerpt"]["start"]==.2 and abs(task["range"][1]-2.6)<.0001
            assert b'private-student' not in raw
    assert len(local(p)["tasks"])==n
    seed(p,n)

def teacher(a,state):
    if a.tool.is_visible(): a.p.get_by_title("닫기",exact=True).click()
    a.button("과제·레슨").click()
    a.p.get_by_label("강사 보기 · 레슨부터 열기").set_checked(state)
    a.p.get_by_title("닫기",exact=True).click()

def cases():
    with demo(640,850) as a:
        p,t=a.p,a.tool
        assign(a)
        print("N115 excerpt, receipt mapping and isolation OK",flush=True)
        a.button("과제·레슨").click()
        def field(label): return p.locator('dialog').get_by_label(label,exact=True)
        for i in range(3):
            field("대표본 선택").select_option("practice-0-"+str(i))
            field("학생 질문").fill("질문"+str(i+1))
            a.button("이 기기에 제출").click()
            if i==0:
                field("강사 피드백").fill("첫 답장")
                a.button("답변 저장").click()
            if i==1:
                with p.expect_download() as dl: a.button("제출 파일 저장").click()
                path=a.folder/"submission.stv"
                dl.value.save_as(path)
        p.get_by_title("닫기",exact=True).click()
        a.open("N118")
        t.get_by_label("수업일",exact=True).fill("2030-02-01")
        t.get_by_label("목표일",exact=True).fill("2000-02-02")
        expect(t).to_contain_text("지각 제출")
        expect(t).to_contain_text("미검토")
        t.get_by_label("ICS ·").first.check()
        t.get_by_label("수업일",exact=True).fill("2030-02-02")
        expect(a.button("↓ ICS · 0")).to_be_disabled()
        t.get_by_label("ICS ·").first.check()
        with p.expect_download() as dl:a.button("↓ ICS · 1").click()
        data=dl.value.path().read_text()
        assert data.count("BEGIN:VEVENT")==1 and ("20300202" in data)!=("20000202" in data)
        assert "질문" not in data
        a.textbutton("첫 질문과 대표본").click()
        expect(t).to_contain_text("제출 이력 · 3")
        expect(t).to_contain_text("조건 차이")
        expect(t).to_contain_text("「질문1」")
        expect(t).to_contain_text("원곡")
        a.textbutton("▶ 지적 전").click()
        expect(t.locator(".tool-stop")).to_contain_text("지적 전")
        a.textbutton("▶ 최근 재제출").click()
        expect(t.locator(".tool-stop")).to_contain_text("최근 재제출")
        t.locator(".tool-stop").click()
        a.shot("review-bound")
        a.field("요청 시작",.3)
        a.field("요청 끝",1.75)
        t.get_by_label("이번 판단 근거").fill("연결 확인")
        a.button("해결").click()
        expect(t).to_contain_text("✓ 연결 확인")
        a.open("N113")
        expect(t.get_by_label("요청 시작")).to_have_value("0.3")
        expect(t.get_by_label("요청 끝")).to_have_value("1.75")
        expect(a.textbutton("지적 전")).to_contain_text("00:00.30 – 00:01.75")
        expect(t).to_contain_text("00:00.50 – 00:01.95")
        expect(a.textbutton("원곡의 이 구간")).to_have_count(0)
        print("N113 N118 calendar, review latest and original question in three submissions OK",flush=True)
        a.open("N122")
        for i in range(2):
            t.locator('input[accept=".stv"]').set_input_files(path)
            expect(a.button("새 제출 추가")).to_be_disabled()
            if not i:
                a.button("별도 보관").click()
                expect(a.button("다시 대조")).to_be_visible()
            else:a.button("중복 건너뛰기").click()
        a.button("다시 대조").click()
        a.button("중복 건너뛰기").click()
        assert len(local(p)["tasks"][0]["prior"])==2
        a.button("별도 사본 지우기").click()
        expect(a.button("다시 대조")).to_have_count(0)
        print("N122 skipped duplicates and inspected isolated submission without linking OK",flush=True)

    with demo(390,844) as a:
        p,t=a.p,a.tool
        teacher(a,True)
        a.practice()
        a.open("K07")
        t.locator('input[accept="video/*"]').set_input_files("public/lessons/warmup.webm")
        video=t.locator('video')
        video.wait_for()
        p.wait_for_function("document.querySelector('.tool-detail video').duration>6")
        for i in range(3):
            video.evaluate("(v,t)=>v.currentTime=t",i+1)
            t.get_by_label('질문 또는 동작').fill("영상 확인 "+str(i))
            a.button("+ ?").click()
        a.textbutton("영상 확인 1").click()
        a.textbutton("이 질문 반복하고 연습").click()
        expect(t).to_contain_text("오늘 남은 질문 · 3 / 3")
        a.textbutton("질문 지점 반복").click()
        p.wait_for_function("document.querySelector('.tool-detail video')?.currentTime>.04")
        a.textbutton("이 질문 연습 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(a.button("이 질문에만 붙이고 확인 대기")).to_be_enabled(timeout=20000)
        a.button("이 질문에만 붙이고 확인 대기").click()
        expect(t).to_contain_text("오늘 남은 질문 · 2 / 3")
        expect(t).to_contain_text("확인 대기")
        a.shot('video-answer')
        a.button('이 질문 확인 완료').click()
        expect(t).to_contain_text("확인 완료")
        a.button('첨부 해제하고 오늘로').click()
        expect(t).to_contain_text("오늘 남은 질문 · 3 / 3")
        a.button("이 질문에만 붙이고 확인 대기").click()
        expect(t).to_contain_text("오늘 남은 질문 · 2 / 3")
        teacher(a,False)
        a.button("오늘").click()
        expect(p.locator("dialog")).to_contain_text("오늘 남은 영상 질문 · 2")
        print("K07/N114 three video prompts, one synthetic retry attached to one only, Today shows two OK",flush=True)

if __name__=="__main__":cases()
