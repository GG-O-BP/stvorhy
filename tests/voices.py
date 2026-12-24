"""Listen to a group of three generated voices before exporting the selected passage."""

import array
import math
import os
import shutil
import tempfile
import wave
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    page = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844},
        permissions=["microphone", "camera"],
        service_workers="block",
    )
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)

    def shot(name):
        if shots:
            page.wait_for_timeout(330)
            page.screenshot(path=Path(shots) / (name + ".png"))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def click(name):
        button(name).click()

    def close():
        page.get_by_title("닫기", exact=True).click()

    def fill(label, value):
        field = page.locator("dialog").get_by_label(label, exact=True)
        field.fill(value)
        page.keyboard.press("Tab")

    def book():
        return page.evaluate(
            "JSON.parse(localStorage.getItem('stvorhy-coach-v1/내 연습'))"
        )

    def save(name):
        with page.expect_download() as dl:
            click(name)
        path = Path(tmp) / (name + ".stv")
        dl.value.save_as(path)
        return path

    click("트레이닝")
    click("합성 예시 열기")
    click("구간·반복")
    fill("시작", "0.25")
    fill("끝", "1.75")
    click("이 구간 연습")
    click("과제·레슨")
    fill("목표", "세 성부로 듣기")
    click("현재 조건으로 과제 저장")
    expect(button("과제 열기")).to_be_visible()
    page.evaluate(
        """async task=>{
        const db=await new Promise(resolve=>{const q=indexedDB.open('stvorhy',1);q.onsuccess=()=>resolve(q.result)})
        const tx=db.transaction(['audio','index'],'readwrite')
        const key='stvorhy-coach-v1/내 연습'
        const b=JSON.parse(localStorage.getItem(key))
        b.voices=[]
        for(let i=0;i<3;i++){
          const id='part-'+i, hz=[220,330,440][i],role=i===0?'강사 시범':'수강생'
          const frames=Array.from({length:125},(_,n)=>({t:n*.016,hz,level:-20,peak:-8,confidence:1,clarity:1}))
          const student={start:0,samples:Float32Array.from({length:88200},(_,j)=>.15*Math.sin(2*Math.PI*hz*j/44100)),frames}
          const song={uid:task.source,name:'세 성부',kind:'트레이닝',duration:2,student}
          const summary={id,offset:0,profile:'내 연습',role,low:50,high:70,title:song.name,source:task.source,goal:'',created:Date.now()+i*2000,seconds:2,match:null,notes:[],taskId:task.id,conditions:{key:task.key,tempo:task.tempo,gate:-50,latency:0,device:'',a4:440,bpm:96,checked:true,range:[0,2],guide:0,backing:0,freeTime:false,intent:'화음'}}
          tx.objectStore('index').put(summary,id)
          tx.objectStore('audio').put(song,id)
          b.voices.push({id,take:id,name:['베이스','테너','소프라노'][i],gain:.75,shift:i*30,solo:false,mute:false})
        }
        localStorage.setItem(key,JSON.stringify(b))
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""",
        book()["tasks"][0],
    )
    page.reload()
    click("과제·레슨")
    click("과제 열기")
    click("구간·반복")
    expand(page, "성부별 리허설")
    expect(page.locator(".voice-stem")).to_have_count(3)
    page.locator(".voice-stem").first.evaluate("e=>e.scrollIntoView({block:'center'})")
    monitor = page.locator(".stem-listen")
    monitor.get_by_role("checkbox", name="반주 포함").uncheck()
    for w, h in [(320, 640), (390, 844), (844, 390), (1380, 910)]:
        page.set_viewport_size({"width": w, "height": h})
        monitor.evaluate("e=>e.scrollIntoView({block:'center'})")
        shot("monitor-" + str(w))
        assert monitor.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.set_viewport_size({"width": 390, "height": 844})
    for mode in ["내 성부만", "내 성부 없이", "저장할 믹스"]:
        click(mode)
        expect(button(mode)).to_have_attribute("aria-pressed", "true")
        expect(page.get_by_label("성부 재생 위치")).to_be_visible()
    monitor.evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("playing")
    click("성부 듣기 중지")
    page.locator(".double-review summary").click()
    click("좌우로 듣기")
    expect(page.locator(".double-wave")).to_have_count(2)
    click("듣기 중지")
    page.locator(".double-review summary").click()
    page.locator(".voice-stem").nth(1).get_by_role("button", name="음소거").click()
    output = save("합창 WAV 저장")
    with wave.open(str(output)) as wav:
        assert (
            wav.getnchannels() == 1
            and wav.getframerate() == 44100
            and wav.getnframes() == 66150
        )
        samples = array.array("h", wav.readframes(wav.getnframes()))

        def amplitude(hz):
            turns = [2 * math.pi * hz * i / 44100 for i in range(len(samples))]
            return (
                2
                * math.hypot(
                    sum(math.cos(t) * x for t, x in zip(turns, samples)),
                    sum(math.sin(t) * x for t, x in zip(turns, samples)),
                )
                / (32768 * len(samples))
            )

        levels = [amplitude(i) for i in [220, 330, 440]]
        print("voice levels", levels, flush=True)
        assert levels[0] > 0.10 and levels[1] < 0.00001 and levels[2] > 0.10
    assert book()["voices"][1]["mute"]
    click("내 성부 제외")
    expect(page.locator("dialog")).to_be_hidden()
    expect(page.locator(".now strong")).to_contain_text("베이스")
    assert not errors, errors
    browser.close()
