"""One-way live studio. Only the instructor uses Chrome's synthetic camera or microphone."""

import os, shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    base = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
    shots = Path(os.getenv("STVORHY_SHOTS", tmp))
    errs = []

    def btn(p, n):
        return p.get_by_role("button", name=n, exact=True)

    def field(p, n):
        return p.locator("dialog").get_by_label(n, exact=True)

    def enter(p, teacher):
        p.goto(base)
        btn(p, "과제·레슨").click()
        btn(p, "그룹 수업 열기" if teacher else "학생으로 참가").click()
        expect(p.locator(".active-room")).to_be_visible()

    def view(teacher, width):
        p = b.new_page(
            locale="ko-KR",
            viewport=dict(width=width, height=840),
            permissions=["microphone", "camera"] if teacher else [],
            service_workers="block",
        )
        p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errs.append(str(e)))
        p.add_init_script("""{
   window.peers=[];window.calls=0;window.streams=[];window.startTimes=[];
   const capture=navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices)
   if(capture) navigator.mediaDevices.getUserMedia=async v=>{calls++;const s=await capture(v);streams.push(s);return s}
   const Old=window.RTCPeerConnection
   window.RTCPeerConnection=class extends Old{constructor(...args){super(...args);peers.push(this)}}
   const start=AudioBufferSourceNode.prototype.start
   AudioBufferSourceNode.prototype.start=function(t,...args){startTimes.push(performance.timeOrigin+performance.now()+1000*(t-this.context.currentTime));return start.call(this,t,...args)}
  }""")
        enter(p, teacher)
        return p

    def connect(teacher, student, number):
        btn(teacher, "＋ 학생 한 명 초대").click()
        offer = field(teacher, "학생 초대 코드").input_value()
        assert offer.startswith("합창1-")
        field(student, "강사 초대 코드").fill(offer)
        btn(student, "응답 만들기").click()
        answer = field(student, "강사용 응답 코드").input_value()
        field(teacher, "학생 응답 코드").fill(answer)
        btn(teacher, "입장 수락").click()
        expect(teacher.locator(".seats [role=listitem]")).to_have_count(number)
        expect(student.locator(".room-head")).to_contain_text("연결됨")
        expect(student.locator(".class-pulse")).to_contain_text("연결 왕복")

    try:
        t = view(True, 1280)
        a = view(False, 390)
        z = view(False, 320)
        connect(t, a, 1)
        connect(t, z, 2)
        btn(z, "질문 있어요").click()
        expect(t.locator(".seats [role=listitem]").nth(1)).to_contain_text(
            "질문 있어요"
        )
        btn(t, "시범 듣기").click()
        for p in [a, z]:
            expect(p.locator(".active-room [role=status]")).to_contain_text(
                "강사 · 시범 듣기"
            )
            assert p.evaluate(
                "calls===0 && peers.every(p=>p.getSenders().every(s=>!s.track))"
            )
        assert t.evaluate("calls===0")
        btn(t, "카메라·마이크 미리보기").click()
        expect(t.locator(".broadcast-stage")).to_contain_text("미리보기")
        assert t.evaluate("peers.every(p=>p.getSenders().every(s=>!s.track))")
        for p in [a, z]:
            expect(p.locator(".broadcast-stage")).to_have_count(0)
        btn(t, "입장한 학생에게 송출").click()
        for p in [a, z]:
            btn(p, "강사 소리 켜기").click()
            p.wait_for_function("document.querySelector('.cast-picture')?.videoWidth>0")
            p.wait_for_function(
                """async()=>{const s=await peers[0].getStats();return ['audio','video'].every(k=>[...s.values()].some(r=>r.type==='inbound-rtp'&&r.kind===k&&r.bytesReceived>0))}"""
            )
            assert p.evaluate(
                "calls===0 && peers.every(p=>p.getSenders().every(s=>!s.track))"
            )
            assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        print(
            "Two learners received only the instructor camera and microphone",
            flush=True,
        )
        btn(t, "강사 시범 녹화").click()
        t.wait_for_timeout(1350)
        btn(t, "녹화 마치고 보관").click()
        t.locator(".attendance").evaluate("e=>e.scrollIntoView({block:'center'})")
        t.screenshot(path=shots / "group-host.png")
        a.screenshot(path=shots / "group-view.png")
        btn(t, "송출·장치 끄기").click()
        for p in [a, z]:
            expect(p.locator(".broadcast-stage")).to_have_count(0)
        assert t.evaluate(
            "streams.flatMap(s=>s.getTracks()).every(t=>t.readyState==='ended')"
        )
        t.wait_for_function("peers.every(p=>p.getSenders().every(s=>!s.track))")
        field(t, "그룹 BPM").fill("144")
        t.keyboard.press("Tab")
        btn(t, "전원에게 음형 제안").click()
        for p in [a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("144 BPM")
            btn(p, "참여 준비").click()
        expect(t.locator(".cue-stage")).to_contain_text("준비 2 / 2")
        btn(t, "준비한 학생과 시작").click()
        for p in [t, a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("시범 듣기")
        targets = [p.evaluate("startTimes.at(-7)") for p in [t, a, z]]
        assert max(targets) - min(targets) < 240, targets
        print(
            "Three scheduled Web Audio guides, estimated start time difference (ms)",
            round(max(targets) - min(targets), 2),
            flush=True,
        )
        btn(z, "내 연습 중지").hover()
        z.wait_for_timeout(240)
        assert (
            btn(z, "내 연습 중지").evaluate("e=>getComputedStyle(e).backgroundColor")
            == "rgb(121, 23, 23)"
        )
        z.screenshot(path=shots / "group-guide.png")
        btn(a, "내 연습 중지").click()
        expect(t.locator(".seats [role=listitem]").first).to_contain_text("관찰")
        expect(z.locator(".cue-stage")).to_contain_text("내 차례 · 반주")
        btn(t, "모두 중지").click()
        expect(z.locator(".cue-stage")).to_have_count(0)
        btn(t, "1번 연결 해제").click()
        expect(a.locator(".room-head")).to_contain_text("입장 전")
        expect(t.locator(".seats [role=listitem]")).to_have_count(1)
        btn(t, "음성만 준비").click()
        btn(t, "입장한 학생에게 송출").click()
        expect(z.locator(".cast-audio")).to_have_count(1)
        btn(t, "수업 종료").click()
        expect(z.locator(".room-head")).to_contain_text("입장 전")
        assert t.evaluate(
            "streams.flatMap(s=>s.getTracks()).every(t=>t.readyState==='ended')&&peers.every(p=>p.connectionState==='closed')"
        )
        expect(btn(t, "그룹 수업 열기")).to_be_focused()
        enter(t, True)
        field(t, "보관한 수업").select_option(index=1)
        video = t.locator(".film-library video")
        video.evaluate("e=>e.play()")
        t.wait_for_function(
            "document.querySelector('.film-library video')?.currentTime>.05"
        )
        with t.expect_download() as dl:
            btn(t, "다시보기 파일 저장").click()
        assert Path(dl.value.path()).stat().st_size > 1024
        btn(t, "보관함에서 지우기").click()
        btn(t, "이 수업 삭제 확인").click()
        expect(t.locator(".film-library video")).to_have_count(0)
        assert not errs, errs
        print(
            "Independent stop, instructor removal, audio-only mode, recording, restart, playback, export and delete OK"
        )
    except Exception:
        print(errs)
        for p in b.contexts:
            if p.pages:
                print(p.pages[0].locator("dialog").inner_text()[:340])
        raise
    finally:
        b.close()
