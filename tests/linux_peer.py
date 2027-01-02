"""Tauri ↔ Chrome on the same host. Run only through linux_peer.sh."""

import base64
import ctypes as c
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from http.client import HTTPConnection
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

if (
    not __debug__
    or list(Path("/dev").glob("video*"))
    or list(Path("/dev/snd").glob("pcm*"))
    or Path("/run/user").exists()
):
    raise SystemExit("A private mount namespace without physical devices is required")
assert (
    os.environ["PULSE_SERVER"] == "unix:" + os.environ["PULSE_RUNTIME_PATH"] + "/pulse"
)
url = os.environ.get("STVORHY_URL", "http://127.0.0.1:1421")
assert re.fullmatch("http://127[.]0[.]0[.]1:[0-9]+/?", url)
exe = Path(sys.argv[1]).resolve(strict=True)
shots = Path(os.environ.get("STVORHY_SHOTS", os.environ["HOME"]))
shots.mkdir(parents=True, exist_ok=True)


def vacant():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


driver_port, native_port = vacant(), vacant()


def query(method, route, data=None):
    client = HTTPConnection("127.0.0.1", driver_port, timeout=28)
    try:
        client.request(
            method,
            route,
            json.dumps(data).encode() if data else None,
            {"Content-Type": "application/json"},
        )
        response = client.getresponse()
        obj = json.loads(response.read())["value"]
        if response.status >= 400:
            raise ValueError(str(obj)[:300])
        return obj
    finally:
        client.close()


def js(script, *args):
    return query("POST", session + "/execute/sync", {"script": script, "args": args})


def shot(name):
    data = query("GET", session + "/screenshot")
    (shots / (name + ".png")).write_bytes(base64.b64decode(data))


def wait(predicate, *args, seconds=8):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        value = js("return (" + predicate + ")", *args)
        if value:
            return value
        time.sleep(0.075)
    raise AssertionError((predicate, js("return document.body.innerText.slice(-470)")))


def click(n):
    wait(
        """Array.from(document.querySelectorAll('button')).some(b=>(b.innerText.trim()===arguments[0]||b.title===arguments[0]||b.getAttribute('aria-label')===arguments[0])&&!b.disabled)""",
        n,
    )
    js(
        """let b=Array.from(document.querySelectorAll('button')).filter(b=>(b.innerText.trim()===arguments[0]||b.title===arguments[0]||b.getAttribute('aria-label')===arguments[0])&&!b.disabled).pop()
      b.scrollIntoView({block:'center'});b.click()""",
        n,
    )


def fill(n, s):
    js(
        """const t=[...document.querySelectorAll('textarea')].find(t=>t.getAttribute('aria-label')===arguments[0])
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[1])
        t.dispatchEvent(new Event('input',{bubbles:true}))""",
        n,
        s,
    )


def read(n):
    return wait(
        """[...document.querySelectorAll('textarea')].find(t=>t.getAttribute('aria-label')===arguments[0])?.value""",
        n,
    )


def virtual_keys():
    lib = c.CDLL("libasound.so.2")
    device = c.c_void_p()
    assert lib.snd_seq_open(c.byref(device), b"default", 1, 0) == 0
    lib.snd_seq_set_client_name(device, b"Stvorhy Test")
    port = lib.snd_seq_create_simple_port(device, b"Keys", 33, 2 | (1 << 17))
    assert port >= 0

    def play(cmd, n, v):
        data = bytearray(28)
        data[0], data[3], data[13], data[14] = cmd, 253, port, 254
        if cmd == 10:
            data[20], data[24] = n, v
        else:
            data[17], data[18] = n, v
        assert lib.snd_seq_event_output_direct(device, bytes(data)) >= 0

    return play, lambda: lib.snd_seq_close(device)


def keyboard():
    click("음형·청음")
    wait("document.querySelectorAll('.grand button').length===88")
    js("document.querySelector('.concert').closest('details.coach-fold').querySelector('summary').click()")
    time.sleep(0.75)
    js("document.querySelector('.concert').scrollIntoView({block:'start'})")
    time.sleep(0.35)
    if "before" in sys.argv:
        shot("linux-midi-before")
        return
    play, remove = virtual_keys()
    click("MIDI 건반 연결")
    wait("document.querySelector('.concert').innerText.includes('MIDI 입력 1개')")

    def pressed(wanted):
        wait(
            """JSON.stringify([...document.querySelectorAll('.grand button[data-playing=true]')].map(e=>+e.dataset.note))===JSON.stringify(arguments[0])""",
            wanted,
        )

    play(6, 60, 100)
    play(6, 64, 108)
    pressed([60, 64])
    play(10, 64, 127)
    play(7, 60, 0)
    play(6, 64, 0)
    time.sleep(0.13)
    pressed([60, 64])
    js("document.querySelector('.concert').scrollIntoView({block:'start'})")
    time.sleep(0.22)
    wait("document.querySelector('.key-voices')?.innerText.includes('페달 밟음')")
    wait("document.querySelector('.key-voices')?.innerText.includes('4반음')")
    shot("linux-midi")
    play(10, 64, 0)
    pressed([])
    extra, eject = virtual_keys()
    wait("document.querySelector('.concert').innerText.includes('MIDI 입력 2개')")
    play(6, 60, 100)
    extra(6, 60, 92)
    extra(6, 67, 92)
    pressed([60, 67])
    eject()
    pressed([60])
    remove()
    pressed([])
    wait("document.querySelector('.concert').innerText.includes('MIDI 입력 0개')")
    click("MIDI 입력 0개 · 해제")
    print(
        "ALSA hotplug, chord, release, pedal, identical pitches, two ports and removal OK"
    )


def browser_btn(p, name):
    return p.get_by_role("button", name=name, exact=True)


def field(p, name):
    return p.locator("dialog").get_by_label(name, exact=True)


def pair_keys(p, host):
    p.goto(url)
    browser_btn(p, "음형·청음").click()
    expand(p, "건반으로 음형 만들기")
    p.locator(".concert summary").click()
    if not js("return document.querySelector('.concert').closest('.coach-box').open"):
        js("document.querySelector('.concert').closest('.coach-box').querySelector('summary').click()")
    if not js("return document.querySelector('.concert details').open"):
        js("document.querySelector('.concert summary').click()")
    if host:
        click("초대 코드 만들기")
    else:
        browser_btn(p, "초대 코드 만들기").click()
    for here in (host, not host):
        if here:
            code = read("내 건반 코드")
            field(p, "상대 건반 코드").fill(code)
            browser_btn(p, "코드 연결").click()
        else:
            code = field(p, "내 건반 코드").input_value()
            fill("상대 건반 코드", code)
            click("코드 연결")
    wait(
        "document.querySelector('.concert [role=status]').innerText.includes('연결됨')"
    )
    expect(p.locator(".concert [role=status]")).to_contain_text("건반 연결됨")
    wait("document.querySelector('.key-link').innerText.includes('왕복')")
    click("현재 음형 보내기")
    expect(p.locator(".received-score")).to_contain_text("BPM")
    wait(
        "document.querySelector('.share-score').innerText.includes('상대 기기에 도착')"
    )
    browser_btn(p, "현재 음형 보내기").click()
    wait("document.querySelector('.phrase-scroll svg')?.clientHeight>=110")
    expect(p.locator(".share-score")).to_contain_text("상대 기기에 도착")
    click("시범 듣기 전달")
    expect(p.locator(".live-cues strong")).to_contain_text("상대 · 시범 듣기")
    browser_btn(p, "잠깐 멈춤 전달").click()
    wait("document.querySelector('.live-cues strong').innerText.includes('잠깐 멈춤')")
    js("document.querySelector('.concert button[data-note=\"64\"]').click()")
    expect(p.locator('.grand [data-note="64"]')).to_have_attribute(
        "data-playing", "true"
    )
    expect(p.locator('.grand [data-note="64"]')).to_have_attribute(
        "data-playing", "false"
    )
    if host:
        click("교대 연습 제안")
        browser_btn(p, "수락하고 함께 시작").click()
        wait("document.querySelector('.cue-stage')?.innerText.includes('시범 듣기')")
        browser_btn(p, "양쪽 재생 중지").click()
        wait("document.querySelector('.cue-stage')?.innerText.includes('연습 중지')")
    shot("linux-cues")
    if host:
        click("건반 연결 해제")
        expect(p.locator(".concert [role=status]")).to_contain_text("종료")
    else:
        browser_btn(p, "건반 연결 해제").click()
        wait(
            "document.querySelector('.concert [role=status]').innerText.includes('종료')"
        )
        wait(
            "Array.from(document.querySelectorAll('.concert button')).some(b=>b.innerText==='초대 코드 만들기')"
        )
    print("Keyboard", "Linux offer" if host else "Chrome offer", "OK")


def enter_web(p, teacher):
    p.goto(url)
    browser_btn(p, "과제·레슨").click()
    browser_btn(p, "그룹 수업 열기" if teacher else "학생으로 참가").click()
    expect(p.locator(".active-room")).to_be_visible()


def synth_camera():
    # Avoid all device access by producing an animated picture and an A4 locally.
    installed = js("""window.captures=[];window.errors=[]
        window.addEventListener("unhandledrejection",e=>errors.push(String(e.reason)))
        window.addEventListener("error",e=>errors.push(String(e.message)))
        window.demoCapture=async ({video})=>{
            const ac = new AudioContext({sampleRate:48000})
            await ac.resume()
            const send=ac.createMediaStreamDestination()
            const tone=ac.createOscillator()
            tone.frequency.value=440
            tone.connect(send);tone.start()
            const stream=send.stream
            const doc=document.createElement('canvas')
            doc.width=640;doc.height=360
            const g=doc.getContext('2d')
            if(video){
              let i=0
              const step=()=>{
                g.fillStyle='#173c37';g.fillRect(0,0,640,360)
                g.fillStyle='#d0f984';g.fillRect(0,300,10*(i++%64),7)
                g.fillStyle='white';g.font='600 36px sans-serif';g.fillText('가상 카메라  ·  A4',145,185)
              }
              step()
              const timer = setInterval(step,50)
              stream.addTrack(doc.captureStream(20).getVideoTracks()[0])
              stream.getVideoTracks()[0].addEventListener('ended',()=>clearInterval(timer))
            }
            captures.push(stream)
            return stream
        }
        const facade = Object.create(null)
        Object.defineProperty(facade, 'getUserMedia', {value:demoCapture})
        Object.defineProperty(navigator,'mediaDevices',{value:facade})
        return navigator.mediaDevices.getUserMedia===demoCapture""")
    if not installed:
        raise RuntimeError("Could not install generated source")


def class_host(p):
    enter_web(p, False)
    click("그룹 수업 열기")
    synth_camera()
    click("＋ 학생 한 명 초대")
    code = read("학생 초대 코드")
    field(p, "강사 초대 코드").fill(code)
    browser_btn(p, "응답 만들기").click()
    fill("학생 응답 코드", field(p, "강사용 응답 코드").input_value())
    click("입장 수락")
    expect(p.locator(".class-pulse")).to_contain_text("연결 왕복")
    browser_btn(p, "질문 있어요").click()
    wait("document.querySelector('.seats').innerText.includes('질문 있어요')")
    print("Linux teacher, Chrome student and return signal OK")
    if not js("return navigator.mediaDevices.getUserMedia === window.demoCapture"):
        raise RuntimeError("Missing synthetic source")
    click("카메라·마이크 미리보기")
    wait(
        "captures.length===1 && document.querySelector('.cast-picture')?.videoWidth===640"
    )
    if not js(
        "return document.querySelector('.cast-picture').srcObject.getVideoTracks()[0] === captures[0].getVideoTracks()[0]"
    ):
        raise RuntimeError("Unexpected video source")
    assert p.locator(".broadcast-stage").count() == 0
    click("입장한 학생에게 송출")
    browser_btn(p, "강사 소리 켜기").click()
    p.wait_for_function("document.querySelector('.cast-picture')?.videoWidth===640")
    p.wait_for_function("""async()=>{let stats=await peers[0].getStats()
        const inbound=[...stats.values()].filter(r=>r.type==='inbound-rtp')
        return inbound.some(r=>r.kind==='audio'&&r.totalAudioEnergy>0)&&inbound.some(r=>r.kind==='video'&&r.framesDecoded>=4)}""")
    assert p.evaluate("peers[0].getSenders().every(s=>!s.track)")
    p.screenshot(path=shots / "web-received.png")
    shot("linux-host")
    print("Linux → Chrome audio energy and decoded moving video OK")
    click("송출·장치 끄기")
    expect(p.locator(".broadcast-stage")).to_have_count(0)
    wait("captures[0].getTracks().every(t=>t.readyState==='ended')")
    click("음성만 준비")
    wait("captures.length===2 && captures[1].getVideoTracks().length===0")
    click("입장한 학생에게 송출")
    browser_btn(p, "강사 소리 켜기").click()
    expect(p.locator(".broadcast-stage")).to_be_visible()
    baseline = p.evaluate("""async()=>[...(await peers[0].getStats()).values()]
      .find(r=>r.type==='inbound-rtp'&&r.kind==='audio').totalAudioEnergy""")
    p.wait_for_function(
        """async level=>[...(await peers[0].getStats()).values()]
      .some(r=>r.type==='inbound-rtp'&&r.kind==='audio'&&r.totalAudioEnergy>level)""",
        arg=baseline,
    )
    click("송출·장치 끄기")
    wait("captures[1].getTracks().every(t=>t.readyState==='ended')")
    expect(p.locator(".broadcast-stage")).to_have_count(0)
    print("Audio-only restart and stop OK")
    click("전원에게 음형 제안")
    browser_btn(p, "참여 준비").click()
    click("준비한 학생과 시작")
    expect(p.locator(".cue-stage")).to_contain_text("시범 듣기")
    wait("document.querySelector('.cue-stage').innerText.includes('시범 듣기')")
    click("모두 중지")
    click("수업 종료")
    expect(p.locator(".room-head")).to_contain_text("입장 전")
    print("Linux teacher stop and shared exercise OK")


def peak():
    import array

    with subprocess.Popen(
        [
            "parec",
            "--device=Solo.monitor",
            "--raw",
            "--format=float32le",
            "--channels=1",
            "--rate=48000",
            "--latency-msec=20",
        ],
        stdout=subprocess.PIPE,
    ) as rec:
        try:
            data = array.array("f", rec.stdout.read(48000 * 4))
            return max(map(abs, data))
        finally:
            rec.terminate()


def class_student(p):
    seconds = int(os.environ.get("STVORHY_CLASS_SECONDS", "10"))
    assert 10 <= seconds <= 300
    enter_web(p, True)
    click("학생으로 참가")
    browser_btn(p, "＋ 학생 한 명 초대").click()
    fill("강사 초대 코드", field(p, "학생 초대 코드").input_value())
    click("응답 만들기")
    field(p, "학생 응답 코드").fill(read("강사용 응답 코드"))
    browser_btn(p, "입장 수락").click()
    wait("document.querySelector('.class-pulse')?.innerText.includes('연결 왕복')")
    print("Chrome teacher, Linux student connected")
    browser_btn(p, "카메라·마이크 미리보기").click()
    browser_btn(p, "입장한 학생에게 송출").click()
    wait("document.querySelector('.listen-cast')")
    assert peak() < 0.0001
    click("강사 소리 켜기")
    wait("document.querySelector('.listen-cast').getAttribute('aria-pressed')==='true'")
    wait("document.querySelector('.cast-picture')?.videoWidth>0")
    js("""const node=document.querySelector('.cast-picture')
        const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120
        const g=canvas.getContext('2d',{willReadFrequently:true})
        window.pictureCount=0
        window.movingCount=0
        window.lastMovement=performance.now()
        window.longestStill=0
        let previous=null
        const sample=setInterval(()=>{
          if(!node.isConnected){clearInterval(sample);return}
          g.drawImage(node,0,0,160,120)
          const pixels=g.getImageData(0,0,160,120).data
          if(pixels.some((x,i)=>i%4===1&&x>30)){
            pictureCount++
            // A visible first frame and an advancing clock can still hide a freeze.
            let changes=0
            if(previous)for(let i=1;i<pixels.length;i+=4){
              if(Math.abs(pixels[i]-previous[i])>18)changes++
            }
            if(changes>24){
              const now=performance.now()
              longestStill=Math.max(longestStill,now-lastMovement)
              movingCount++
              lastMovement=now
            }
            previous=pixels
          }
        },100)""")
    wait("pictureCount>=4")
    level = peak()
    assert level > 0.001, level
    shot("linux-student")
    print("Chrome → Linux nonblank video and audio", js("return pictureCount"), level)
    try:
        wait("document.querySelector('.cast-picture')?.currentTime>arguments[0]", seconds, seconds=seconds + 7)
        wait("movingCount>5 && performance.now()-lastMovement<1000", seconds=3)
        assert js("return longestStill < 3000"), "the moving test pattern stalled"
    finally:
        print(
            "Content changes, samples, last change (ms ago), longest still (ms), playhead (s)",
            js("""return [movingCount, pictureCount, Math.round(performance.now()-lastMovement),
                Math.round(longestStill), document.querySelector('.cast-picture')?.currentTime]"""),
        )
    assert peak() > 0.001
    print(
        "Longer playback",
        js("return document.querySelector('.cast-picture').currentTime"),
    )
    click("강사 음소거")
    time.sleep(0.25)
    assert peak() < 0.0001
    browser_btn(p, "송출·장치 끄기").click()
    wait("!document.querySelector('.broadcast-stage')")
    click("나가기")
    expect(p.locator(".seats [role=listitem]")).to_have_count(0)


def trainer_keyboard():
    """Operate the installed app via WebDriver keys, including the focus handoffs."""
    assert not Path("/dev/snd").exists()
    assert [name for _, name in socket.if_nameindex()] == ["lo"]
    tab, enter, shift, control = "\ue004", "\ue007", "\ue008", "\ue009"
    home, left, right, end = "\ue011", "\ue012", "\ue014", "\ue010"

    def press(value, modifier=None):
        def key(k, v):
            return {"type": "key" + k, "value": v}

        actions = [key("Down", value), key("Up", value)]
        if modifier:
            actions = [key("Down", modifier)] + actions + [key("Up", modifier)]
        keyboard = {"type": "key", "id": "jp", "actions": actions}
        query("POST", session + "/actions", {"actions": [keyboard]})

    def focused(selector):
        wait("document.activeElement.matches(arguments[0])", selector)

    def active():
        return js("return document.activeElement.innerText.trim().slice(0, 30)")

    def advance(selector, maximum=10):
        for i in range(maximum + 1):
            if js("return document.activeElement.matches(arguments[0])", selector):
                return i
            if i < maximum:
                press(tab)
        raise AssertionError((selector, active()))

    wait("""document.querySelector('header button[aria-label="트레이닝"]') != null""")
    press("k", control)
    focused(".tool-search input")
    for char in "jp":
        press(char)
    press(enter)
    wait("document.querySelectorAll('.jp-preview button').length === 11")
    focused("[data-tool=JP] h3")
    press(tab)
    focused(".jp-skip")
    shot("linux-jp-skip")
    press(enter)
    focused(".jp-primary button:first-child")
    press(tab, shift)
    focused(".jp-preview button")
    for char, ix in ((end, 10), (home, 0), (right, 1), (left, 0), (right, 1)):
        press(char)
        wait("document.activeElement === document.querySelectorAll('.jp-preview button')[arguments[0]]", ix)
        assert not js("return !!document.querySelector('.tool-stop')")
    assert not js("return !!document.querySelector('.jp-preview button[aria-pressed=true]')")
    shot("linux-jp-explore")
    press(enter)
    wait("document.activeElement.ariaPressed === 'true' && !!document.querySelector('.tool-stop')")
    press(tab)
    focused(".jp-primary button:first-child")
    press(tab)
    focused(".jp-primary button.primary")
    press(enter)
    chosen = ".jp-practice-line .jp-units button[aria-pressed=true]"
    wait("document.querySelector(arguments[0])?.innerText === 'っ'", chosen)
    focused(".jp-studio > .jp-primary button:first-child")
    press(tab)
    focused(".jp-primary button.primary")
    press(enter)
    wait("!!document.querySelector('.record-btn.recording')", seconds=12)
    wait("!!document.querySelector('.jp-review')", seconds=30)
    focused("[data-tool=JP] h3")
    press(tab)
    focused(".jp-skip")
    press(enter)
    focused(".jp-primary button:first-child")
    assert "내 녹음" in active()
    advance(chosen, 12)
    assert active() == "っ"
    for _ in range(6):
        if "이 모라에 질문" in active():
            break
        press(tab)
    assert "이 모라에 질문" in active()
    press(enter)
    focused("[data-tool=K04] h3")
    advance("[data-tool=K04] label input")
    for char in "length":
        press(char)
    press(tab)
    assert "질문 남기기" in active()
    press(enter)
    focused("[data-tool=K04] [data-related=JP]")
    wait("document.querySelector('[data-question]')?.innerText.includes('length')")
    shot("linux-jp-keyreturn")
    press(enter)
    wait("document.querySelector(arguments[0])?.innerText === 'っ'", chosen)
    print("Linux keyboard-only song, mora selection, recording, K04 and return OK")


def trainer():
    assert not Path("/dev/snd").exists()
    assert [name for _,name in socket.if_nameindex()] == ["lo"]
    print("Isolated trainer, loopback only, no host sound device")
    # linux_peer.sh supplies a private PulseAudio 440 Hz monitor only.
    wait("""document.querySelector('header button[aria-label="트레이닝"]') != null""")
    shot("linux-jp-entry")
    click("트레이닝")
    click("일본어 가창 트레이너")
    assert wait("document.querySelector('.jp-songs select')?.options.length") == 12
    js("""const select=document.querySelector('.jp-songs select')
          select.value='7'
          select.dispatchEvent(new Event('change',{bubbles:true}))""")
    click("이 소절로 시작")
    wait("document.querySelector('.jp-origin')?.innerText.includes('青春チョコレート')")
    assert js("return document.querySelector('.jp-origin a').href") == (
        "https://www.uta-net.com/song/313650/"
    )
    n = wait("document.querySelectorAll('.jp-units button').length")
    assert n > 5
    shot("linux-jp-guide")
    print("JP twelve group titles, selected song and retained citation OK", n)
    click("● 소절 녹음")
    wait("document.querySelector('.record-btn.recording')!==null", seconds=16)
    shot("linux-jp-recording")
    wait("document.querySelector('.jp-primary')?.innerText.includes('다시 부르기')", seconds=30)
    shot("linux-jp-review")
    click("▶ 가이드 → 내 녹음")
    wait("document.querySelector('.tool-stop')?.innerText.includes('가이드')")
    wait("!document.querySelector('.tool-stop')", seconds=28)
    js("document.querySelectorAll('.jp-units button')[5].click()")
    click("● 앞뒤 모라와 녹음")
    wait("document.querySelector('.record-btn.recording')!==null", seconds=16)
    wait("document.querySelector('.jp-review')?.innerText.includes('부분 녹음')", seconds=28)
    assert js("return document.querySelectorAll('.jp-units button').length") == n
    shot("linux-jp-repeat")
    print("Guide / private tone, full and partial recording, review and return OK")
    click("이 모라에 질문 →")
    wait("document.querySelector('[data-tool=K04]')!==null")
    js("""const input=[...document.querySelectorAll('[data-tool=K04] label')].find(
            el=>el.innerText.includes('시간에 남길 질문')).querySelector('input')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'모라 경계 확인')
          input.dispatchEvent(new Event('input',{bubbles:true}))""")
    click("이 구간에 질문 남기기")
    wait("document.querySelector('[data-question]')?.innerText.includes('모라 경계 확인')")
    shot("linux-jp-question")
    print("K04 timed question with the partial recording OK")


def run():
    # The native buttons below are located by their Korean accessible names.
    if js("return document.documentElement.lang !== 'ko'"):
        js("document.querySelector('header .settings').click()")
        wait("document.querySelector('#ui-language') !== null")
        js("""const picker = document.querySelector('#ui-language')
              picker.value = 'ko'
              picker.dispatchEvent(new Event('change', {bubbles:true}))""")
        wait("document.documentElement.lang === 'ko'")
        click("닫기")
    print(
        "Runtime",
        js(
            "return [location.protocol,typeof RTCPeerConnection,typeof navigator.requestMIDIAccess,typeof VideoEncoder]"
        ),
    )
    if "pitch-video" in sys.argv:
        from pitch_video import linux_background

        return linux_background(js, wait, click)
    if "trainer" in sys.argv:
        return trainer_keyboard() if "keys" in sys.argv else trainer()
    if "class" not in sys.argv:
        keyboard()
    if "before" in sys.argv:
        return
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome"),
            args=["--use-fake-device-for-media-stream", "--mute-audio"],
        )
        p = browser.new_page(
            locale="ko-KR",
            permissions=["microphone", "camera"], service_workers="block"
        )
        p.set_default_timeout(8500)
        p.add_init_script(
            "window.peers=[];window.RTCPeerConnection=class extends RTCPeerConnection{constructor(...args){super(...args);peers.push(this)}}"
        )
        if "class" not in sys.argv:
            pair_keys(p, True)
            pair_keys(p, False)
            click("닫기")
        click("과제·레슨")
        time.sleep(0.7)
        shot("linux-entry")
        try:
            if "receive" not in sys.argv:
                class_host(p)
            class_student(p)
        except Exception:
            print(
                "App diagnostics",
                js(
                    "return [window.errors,[...document.querySelectorAll('video')].map(v=>[v.paused,v.readyState,v.videoWidth,v.videoHeight,v.currentTime]),window.audioPeak,window.pictureCount,document.querySelector('.room-head')?.innerText,document.querySelector('[role=alert]')?.innerText,document.querySelector('.active-room [role=status]')?.innerText]"
                ),
            )
            print(
                "Browser diagnostics",
                p.evaluate(
                    "async()=>Promise.all(peers.map(async peer=>[peer.connectionState,[...(await peer.getStats()).values()].filter(x=>x.type==='inbound-rtp'||x.type==='outbound-rtp').map(x=>[x.kind,x.bytesSent,x.bytesReceived,x.framesDecoded,x.totalAudioEnergy])]))"
                ),
            )
            raise
        browser.close()


session = ""
driver = subprocess.Popen(
    ["tauri-driver", "--port", str(driver_port), "--native-port", str(native_port)]
)
try:
    time.sleep(0.6)
    result = query(
        "POST",
        "/session",
        {"capabilities": {"alwaysMatch": {"tauri:options": {"application": str(exe)}}}},
    )
    session = "/session/" + result["sessionId"]
    wait("document.querySelector('.now')!==null", seconds=20)
    try:
        run()
    except Exception:
        shot("linux-error")
        raise
finally:
    if session:
        query("DELETE", session)
    driver.terminate()
    driver.wait(timeout=12)
