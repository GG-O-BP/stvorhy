"""Exercise saved per-note review with a controlled, local synthetic fixture."""

import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = Path(os.getenv("STVORHY_SHOTS", ".dev/quality01/shots"))
shots.mkdir(parents=True, exist_ok=True)
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844},
        service_workers="block",
        permissions=["microphone"],
    )
    p.set_default_timeout(9000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "request",
        lambda r: (
            errors.append(r.url)
            if r.url.startswith("http") and not r.url.startswith(url)
            else None
        ),
    )
    p.goto(url)

    def btn(name):
        return p.get_by_role("button", name=name, exact=True)

    def shot(label):
        p.wait_for_timeout(240)
        p.screenshot(path=shots / (label + ".png"))
        assert p.evaluate(
            """[...document.querySelectorAll("dialog,.sheet,.note-review")].every(el=>el.scrollWidth<=el.clientWidth+1)"""
        )

    def field(name):
        return p.locator("dialog").get_by_label(name, exact=True)

    def show_edits():
        # The secondary review reports use native, session-local disclosures.
        section = p.locator("details.coach-fold").filter(
            has=p.get_by_role("heading", name="분석 기준 수정", exact=True)
        )
        if not section.evaluate("item => item.open"):
            section.locator(":scope > summary").click()
        expect(btn("수정 취소")).to_be_visible()

    def open_latest():
        p.reload()
        btn("레슨 기록").click()
        latest = p.locator(".record").first.get_by_role("button", name="열기", exact=True)
        expect(latest).to_be_visible()
        # The mobile sheet can still be sliding under a stationary pointer.
        p.locator("dialog[open] .sheet").evaluate(
            """async sheet => {
              await Promise.all(sheet.getAnimations().map(a => a.finished))
              await document.fonts.ready
            }"""
        )
        latest.click()
        expect(p.locator("dialog")).to_be_hidden()

    def save_take(kind):
        p.evaluate(
            """async (kind)=>{
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('stvorhy',1);q.onsuccess=()=>resolve(q.result);q.onerror=reject})
    const tx=db.transaction(['audio','index'],'readwrite')
    const notes=Array.from({length:24},(_,i)=>[60,62,64,67,69,67,64,62][i%8])
    const count=notes.length*40+15,duration=count*.016
    const cues=notes.map((n,i)=>({t:(i*40+10)*.016,text:'아이우에오카키쿠'[i%8]}))
    const track=(sung)=>{
      const samples=new Float32Array(Math.round(duration*44100)),frames=[]
      let phase=0
      for(let k=0;k<count;k++){
        const t=k*.016, i=Math.floor((k-10)/40), j=(k-10)%40
        const gap=sung&&(i===3||(kind==='sparse'&&i>1))
        const valid=i>=0&&i<notes.length&&!gap&&j>=((sung&&i===6)?9:0)&&j<31
        const cents=sung?(i%2?12:-(i===4?95:68))+5*Math.sin(t*35):0
        const hz=valid?440*2**((notes[i]-69+cents/100)/12):0
        const level=hz?-20:-110
        frames.push({hz,t,confidence:1,clarity:1,level,peak:kind==='clip'&&hz?0:level+3,air:0,ring:0,center:hz*2})
        for(let h=Math.round(t*44100);h<Math.round((k+1)*.016*44100);h++){
          phase+=2*Math.PI*hz/44100
          samples[h]=hz?.15*Math.sin(phase):0
        }
      }
      return {samples,frames,start:0}
    }
    const id=kind, name='모음 · 합성 검사'
    const song={name,uid:'review-'+kind,kind:'건반 음형',duration,guide:track(false),student:track(true),lyrics:{language:'ko',cues}}
    const summary={id,profile:'내 연습',role:'수강생',low:58,high:69,title:name,source:song.uid,goal:'',created:Date.now(),seconds:duration,match:null,notes:[],conditions:{key:0,tempo:1,gate:-60,latency:0,device:'',a4:440,bpm:96,checked:true,range:[0,duration],guide:.5,backing:0,freeTime:kind==='free',intent:'따라 부르기'}}
    if(kind==='takes'){
      for(const [alias,age,role,checked] of [['첫',3000,'수강생',true],['직전',2000,'수강생',true],['비교용',1500,'강사 시범',false]]){
        const old={...summary,id:alias,role,alias,created:summary.created-age,conditions:{...summary.conditions,checked}}
        if(alias==='비교용')old.edits=[{action:'내 옥타브',range:[0,duration],value:-1}]
        tx.objectStore('index').put(old,alias)
        tx.objectStore('audio').put({...song,student:song.guide},alias)
      }
    }
    tx.objectStore('index').put(summary,id)
    tx.objectStore('audio').put(song,id)
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
    db.close()
  }""",
            kind,
        )
        open_latest()

    expect(btn("테이크 복습")).to_be_visible()
    btn("트레이닝").click()
    btn("합성 예시 열기").click()
    caption = p.locator(".note-caption")
    trace = p.get_by_role("slider", name="시간순 음표 탐색")
    btn("테이크 복습").click()
    expect(p.locator("dialog")).to_contain_text("00:07.42")
    shot("new-demo")
    btn("닫기").click()
    save_take("complete")
    btn("테이크 복습").click()
    expect(caption).to_contain_text("95 ct 낮음")
    expect(trace).to_have_attribute("aria-valuenow", "5")
    expect(field("선택한 음표").locator("option")).to_have_count(24)
    shot("new-top")
    for width, height in [
        (320, 640),
        (370, 580),
        (844, 390),
        (834, 1112),
        (1280, 720),
        (1380, 910),
    ]:
        p.set_viewport_size({"width": width, "height": height})
        p.locator(".note-trace").evaluate("e=>e.scrollIntoView({block:'center'})")
        shot("new-" + str(width))
        assert p.evaluate(
            """[...document.querySelectorAll('.note-review :is(select,button)')].every(el=>el.clientWidth>=24&&el.clientHeight>=24)"""
        )
    p.set_viewport_size({"width": 390, "height": 844})
    trace.press("End")
    expect(trace).to_have_attribute("aria-valuenow", "24")
    trace.press("ArrowLeft")
    expect(trace).to_have_attribute("aria-valuenow", "23")
    field("복습할 음").select_option("차이")
    expect(field("선택한 음표").locator("option")).to_have_count(12)
    btn("다음 음").click()
    expect(trace).to_have_attribute("aria-valuenow", "1")
    field("복습할 음").select_option("미대응")
    expect(field("선택한 음표").locator("option")).to_have_count(1)
    expect(caption).to_contain_text("내 소리와 대응 없음")
    expect(caption).to_contain_text("에")
    btn("목표 음 듣기").click()
    expect(btn("목표 음 듣기")).to_have_attribute("aria-pressed", "true")
    cursor = trace.locator('svg > path.note-playhead')
    start_path = cursor.get_attribute("d")
    expect(cursor).not_to_have_attribute("d", start_path)
    shot("new-absent-playing")
    btn("이번 음 듣기").click()
    expect(btn("이번 음 듣기")).to_have_attribute("aria-pressed", "true")
    btn("이번 음 듣기").click()
    expect(btn("이번 음 듣기")).to_have_attribute("aria-pressed", "false")
    expect(cursor).to_have_count(0)
    expect(field("검토 시작 (초)")).to_have_value("0")
    field("강사 판정").select_option("보류")
    expect(field("강사 판정")).to_have_value("보류")
    show_edits()
    field("복습할 음").select_option("보류")
    expect(trace).to_have_attribute("aria-valuenow", "4")
    field("앞뒤 여유").select_option("0")
    btn("검토 범위로").click()
    expect(field("검토 시작 (초)")).to_have_value("2.08")
    expect(field("검토 끝 (초)")).to_have_value("2.576")
    btn("원래 검토 범위로").click()
    expect(field("검토 시작 (초)")).to_have_value("0")
    field("복습할 음").select_option("전체")
    field("선택한 음표").select_option(index=6)
    expect(p.locator(".note-timing").first).to_contain_text("진입 +144 ms")
    btn("강약").click()
    expect(p.locator(".lanes").first).to_be_visible()
    btn("음표 복습").click()
    btn("닫기").click()
    open_latest()
    btn("테이크 복습").click()
    field("복습할 음").select_option("보류")
    expect(field("강사 판정")).to_have_value("보류")
    show_edits()
    btn("수정 취소").click()
    expect(btn("수정 취소")).to_have_count(0)
    btn("닫기").click()
    for kind, msg in [
        ("sparse", "비교 부족"),
        ("clip", "입력 과다"),
        ("free", "자유 박자"),
    ]:
        save_take(kind)
        if kind != "free":
            expect(p.locator(".summary")).to_contain_text(msg)
            shot("new-" + kind)
        btn("테이크 복습").click()
        if kind != "free":
            expect(caption).to_contain_text(msg)
            assert "ct" not in caption.inner_text()
            expect(field("복습할 음").locator('option[value="차이"]')).to_be_disabled()
        else:
            expect(p.locator(".note-timing").first).to_contain_text(msg)
            assert " ms" not in p.locator(".note-timing").first.inner_text()
        shot("review-" + kind)
        btn("닫기").click()
    save_take("takes")
    btn("테이크 복습").click()
    p.evaluate("""()=>{
   const play=AudioBufferSourceNode.prototype.start
   window.played=[]
   AudioBufferSourceNode.prototype.start=function(...args){
      window.played.push(this.buffer.duration)
      return play.apply(this,args)
   }
 }""")
    for name in ["첫 시도 음 듣기", "이전 음 듣기", "이번 음 듣기"]:
        btn(name).click()
        expect(btn(name)).to_have_attribute("aria-pressed", "true")
        p.wait_for_function(
            "n=>window.played.length>=n",
            arg=["첫 시도 음 듣기", "이전 음 듣기", "이번 음 듣기"].index(name) + 1,
        )
    times = p.evaluate("window.played")
    assert all(abs(t - 1.136) < 0.0001 for t in times), times
    btn("이번 음 듣기").click()
    btn("직전 듣기").click()
    expect(btn("직전 듣기")).to_have_attribute("aria-pressed", "true")
    btn("시범 듣기").click()
    expect(btn("시범 듣기")).to_have_attribute("aria-pressed", "true")
    btn("현재 듣기").click()
    expect(btn("현재 듣기")).to_have_attribute("aria-pressed", "true")
    btn("재생 중지").click()
    expect(field("복습 기준")).to_have_count(0)
    p.locator(".note-review").evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("new-takes")
    p.locator(".ear-note summary").click()
    memo = p.locator(".ear-note textarea")
    memo.fill("모음이 끝날 때 낮아짐")
    btn("다음 음").click()
    expect(memo).to_have_value("")
    btn("앞 음").click()
    expect(memo).to_have_value("모음이 끝날 때 낮아짐")
    btn("이 음에 메모 저장").click()
    expect(p.locator(".ear-note p")).to_contain_text("모음이 끝날 때 낮아짐")
    field("비교할 녹음").select_option("비교용")
    field("복습 기준").select_option("비교 녹음")
    expect(p.locator(".note-timing").first).to_contain_text("지연 미확인")
    expect(caption).to_contain_text("높음")
    expect(field("강사 판정")).to_have_count(0)
    field("복습 기준").select_option("가이드")
    p.locator("summary").filter(has_text="자동 음표 경계 편집").click()
    btn("앞 절반 선택").click()
    btn("끝 +16 ms").click()
    btn("음표만 듣기").click()
    expect(p.locator("dialog")).to_be_visible()
    btn("한 음으로 재평가").click()
    expect(field("선택한 음표").locator("option")).to_have_count(25)
    btn("수정 전 추정").click()
    expect(field("선택한 음표").locator("option")).to_have_count(24)
    expect(field("강사 판정")).to_have_count(0)
    btn("수정 반영").click()
    expect(field("선택한 음표").locator("option")).to_have_count(25)
    show_edits()
    btn("수정 취소").click()
    expect(field("선택한 음표").locator("option")).to_have_count(24)
    btn("닫기").click()
    save_take("retry")
    btn("테이크 복습").click()
    field("앞뒤 여유").select_option("1")
    btn("이 음 다시 부르기").click()
    expect(p.locator("dialog")).to_be_hidden()
    expect(btn("녹음 중지")).to_be_visible()
    shot("new-retry")
    # The short punch-in can finish during a screenshot. Observe automatic
    # save and return to review. loop_stop.py exercises manual stop separately.
    expect(p.locator("dialog .note-review")).to_be_visible(timeout=15000)
    assert p.evaluate(
        """async () => {
            const read = q => new Promise((resolve, reject) => {
                q.onsuccess = () => resolve(q.result)
                q.onerror = () => reject(q.error)
            })
            const db = await read(indexedDB.open('stvorhy', 1))
            const rows = await read(db.transaction('index').objectStore('index').getAll())
            db.close()
            const retry = rows.filter(r => r.source === 'review-retry' && r.id !== 'retry')
            return retry.length === 1 && retry[0].seconds > 0 && retry[0].seconds < 4
        }"""
    )
    btn("닫기").click()
    expect(btn("녹음 시작")).to_be_visible()
    assert not errors, errors
    print(
        "Passed aligned review, full note list, listening, grading, persistence, withholding and retry"
    )
    b.close()
