"""Synthetic microphone, manual resume, timeout, timeline, local recovery."""

import os
import shutil
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = Path(os.getenv("STVORHY_SHOTS", ".dev/evidence/shots"))
shots.mkdir(parents=True, exist_ok=True)
with sync_playwright() as w:
    b = w.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        permissions=["microphone"],
        viewport={"width": 390, "height": 844},
        service_workers="block",
    )
    p.set_default_timeout(12000)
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
    p.add_init_script("""{
 window.levels=[]
 window.AudioContext=class extends AudioContext {
   constructor(opts){super(opts);window.engine=this}
 }
 const link=AudioBufferSourceNode.prototype.connect
 AudioBufferSourceNode.prototype.connect=function(target,...args){
    if(target instanceof GainNode)levels.push(target.gain.value)
    return link.call(this,target,...args)
 }
 navigator.mediaDevices.getUserMedia=async()=>{
   const osc=engine.createOscillator(), amp=engine.createGain(), dest=engine.createMediaStreamDestination()
   amp.gain.value=0
   osc.connect(amp).connect(dest)
   osc.start()
   window.sing=f=>{osc.frequency.value=f||260;amp.gain.value=f?.2:0}
   return dest.stream
 }
 }""")
    p.goto(url)

    def btn(name):
        return p.get_by_role("button", name=name, exact=True)

    def field(name):
        return p.locator("dialog").get_by_label(name, exact=True)

    def shot(name):
        p.wait_for_timeout(240)
        p.screenshot(path=shots / (name + ".png"))
        assert p.evaluate(
            """[...document.querySelectorAll('.run-status, dialog,.sheet,.follow-strip,.entry-fields,.speed-plot')].every(e=>e.scrollWidth<=e.clientWidth+1)"""
        )

    btn("음형·청음").click()
    expand(p, "건반으로 음형 만들기")
    field("음형").fill("0:1 -:1 4:1.5 -:1 7:1 4 0")
    btn("건반 연습 열기").click()
    btn("구간·반복").click()
    expand(p, "가창 추종 반주")
    field("진입 대기").select_option("지정한 신호")
    expect(btn("이 구간 추종 녹음")).to_be_disabled()
    field("진입 대기").select_option("첫 음과 쉼 뒤")
    expect(field("대기할 음 확인").locator("option")).to_have_count(3)
    btn("이 음 제외").click()
    expect(p.locator(".follow-strip")).to_contain_text("대기 2곳")
    btn("다시 포함").click()
    field("소리 없이 위치만 추종").check()
    btn("이 구간 추종 녹음").evaluate(
        "e=>e.closest('.coach-box').scrollIntoView({block:'center'})"
    )
    shot("setup")
    p.evaluate("levels.length=0")
    btn("이 구간 추종 녹음").click()
    live = p.locator(".run-status")
    expect(live).to_contain_text("C4 진입 대기")
    p.evaluate("sing(370)")
    p.wait_for_timeout(550)
    expect(live).to_contain_text("C4 진입 대기")
    expect(p.locator(".pitch-info").first).to_contain_text("진입음 C4")
    expect(p.locator(".pitch-info").first).not_to_contain_text("목표 없음")
    shot("live")
    p.evaluate("sing(523.25)")
    expect(live).not_to_contain_text("C4 진입 대기", timeout=2300)
    p.evaluate("sing(0)")
    expect(live).to_contain_text("E4 진입 대기", timeout=3200)
    btn("이어가기").click()
    expect(live).to_contain_text("G4 진입 대기", timeout=4300)
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=22000)
    print("dialog", p.locator("dialog").inner_text()[:180], flush=True)
    shot("review")
    assert p.evaluate("levels.length>0&&levels.every(x=>!x)"), p.evaluate(
        "levels.slice(0,20)"
    )
    nav = field("대기 위치로 이동")
    results = nav.locator("option").all_text_contents()
    print("waits", results, flush=True)
    assert (
        len(results) == 4
        and "목소리" in results[1]
        and "직접" in results[2]
        and "한도" in results[3]
    ), results
    nav.select_option("1")
    field("추종 위치").press("ArrowRight")
    btn("이 대목 듣기").click()
    expect(btn("대목 듣기 중지")).to_be_visible()
    expect(btn("이 대목 듣기")).to_be_visible(timeout=6000)
    p.set_viewport_size({"width": 320, "height": 742})
    shot("narrow")
    p.set_viewport_size({"width": 1300, "height": 890})
    shot("score")
    saved = p.evaluate("""async()=>{
   const read=q=>new Promise((res,rej)=>{q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})
   const db=await read(indexedDB.open("stvorhy"))
   const [row]=await read(db.transaction("index").objectStore("index").getAll())
   const song=await read(db.transaction("audio").objectStore("audio").get(row.id))
   const m=song.follow
   return [row.conditions.freeTime,row.conditions.support,m.silent,m.waits.map(w=>w.exit),
    m.positions.length===m.states.length+1,song.lyrics.cues.every((x,i)=>i>=3||Math.abs(x.t-m.waits[i].to)<.02),
    song.student.frames.some(f=>Math.abs(f.hz-523)<8)]
 }""")
    assert saved == [
        True,
        "무반주",
        True,
        ["voice", "hand", "limit"],
        True,
        True,
        True,
    ], saved
    p.reload()
    btn("레슨 기록").click()
    r = p.locator("dialog .record").first
    r.get_by_role("button", name="열기", exact=True).click()
    btn("테이크 복습").click()
    expect(field("대기 위치로 이동").locator("option")).to_have_count(4)
    assert field("대기 위치로 이동").locator("option").all_text_contents() == results
    assert not errors, errors
    print("silent path, voice/manual/timeout, timestamps, playback and reload", saved)
    b.close()
