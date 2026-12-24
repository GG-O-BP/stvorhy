"""Local end-to-end checks with a fake mic. Simulate a crash only inside this temporary profile."""

import json
import math
import os
import shutil
import struct
import tempfile
import wave
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")
errors = []

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    tone = Path(tmp) / "simulated.wav"
    with wave.open(str(tone), "wb") as mic:
        mic.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        for hz in (262, 294, 330, 392, 330, 294):
            samples = (int(8800 * math.sin(math.tau * hz * i / 44100)) for i in range(22050))
            mic.writeframes(struct.pack("<22050h", *samples))
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio",
              f"--use-file-for-fake-audio-capture={tone}"],
    )
    def new_profile():
        session = b.new_context(
            locale="ko-KR",
            permissions=["microphone", "camera"],
            viewport={"width": 390, "height": 844},
            service_workers="block",
        )
        page = session.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(6800)
        page.goto(url)
        return page, page.locator(".record-btn"), page.locator("dialog[open]")

    p, rec, dialog = new_profile()
    keys="""async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>resolve(r.result)})
      const get=table=>new Promise(resolve=>{const req=db.transaction(table).objectStore(table).getAllKeys();req.onsuccess=()=>resolve(req.result)})
      const audio=await get('audio'),takes=await get('index');db.close()
      return {takes:takes.length,chunks:audio.filter(x=>String(x).includes('/recover/')).length}}"""

    def state():
        return p.evaluate(keys)

    def shot(name):
        if shots:
            p.wait_for_timeout(220)
            p.screenshot(path=Path(shots)/(name+".png"))

    def close():
        p.keyboard.press("Escape")
        expect(dialog).to_have_count(0)

    def tool(code):
        if not dialog.count():
            p.keyboard.press("Control+k")
        elif not p.locator(".tool-search input").count():
            dialog.get_by_role("button",name="도구 찾기",exact=True).click()
        field=p.locator(".tool-search input")
        field.fill(code)
        field.press("Enter")
        el=p.locator(f'[data-tool="{code}"]')
        expect(el).to_be_visible()
        assert not errors, errors
        return el

    def btn(name):
        return dialog.get_by_role("button",name=name,exact=True)

    def record():
        rec.click()
        expect(p.locator(".recording.record-btn")).to_be_visible()
        p.wait_for_timeout(1900)
        rec.click()
        expect(p.locator(".recording.record-btn")).to_have_count(0)
        p.wait_for_timeout(450)

    try:
        p.locator(".studio").wait_for()
        tool("L05")
        btn("모니터 시작").click()
        rewind=p.locator(".pitch-rewind")
        expect(rewind).to_be_visible()
        p.wait_for_timeout(1400)
        rewind.locator("button").first.click()
        expect(rewind.locator("strong")).to_contain_text("모니터")
        assert rewind.locator("svg").bounding_box()["width"] > 200
        assert rewind.locator("svg circle").count() > 8
        shot("monitor")
        p.set_viewport_size({"width":844,"height":390})
        stop = p.get_by_role("button",name="모니터 중지",exact=True)
        stop.click(trial=True)
        shot("monitor-wide")
        p.set_viewport_size({"width":390,"height":844})
        assert state()==dict(takes=0,chunks=0)
        p.keyboard.press("Escape")
        expect(rewind).to_have_count(0)
        print("L05 no saved monitor audio",flush=True)
        tool("L08")
        btn("녹음 대기 켜기").click()
        expect(btn("대기 해제·버리기")).to_be_visible()
        p.wait_for_timeout(840)
        assert state()==dict(takes=0,chunks=0)
        btn("● 2s + 녹음").click()
        expect(p.locator(".recording.record-btn")).to_be_visible()
        p.wait_for_timeout(1590)
        rec.click()
        p.wait_for_timeout(500)
        tool("L08")
        expect(btn("선행부만 듣기")).to_be_visible()
        close()
        assert state()==dict(takes=1,chunks=0),state()
        print("L08 lead preserved, chunks cleared",flush=True)
        rec.click()
        expect(p.locator(".recording.record-btn")).to_be_visible()
        for _ in range(30):
            if state()["chunks"] > 0:
                break
            p.wait_for_timeout(125)
        print("before interrupted save",state(),flush=True)
        assert state()["chunks"] > 0
        # A second window must not race recovery against a recording in progress.
        peer = p.context.new_page()
        peer.goto(url)
        peer.locator(".studio").wait_for()
        peer.keyboard.press("Control+k")
        peer.locator(".tool-search input").fill("L03")
        peer.locator(".tool-search input").press("Enter")
        expect(peer.locator('[data-tool="L03"]')).to_contain_text("복구 대기 녹음이 없습니다.")
        peer.close()
        # Normal pagehide finalizes the recording. Simulate a process exiting
        # before this handler has a chance to run.
        p.evaluate("window.addEventListener('pagehide', e=>e.stopImmediatePropagation(), {capture:true, once:true})")
        p.reload()
        print("after interrupted save",state(),flush=True)
        p.locator(".recover-now").click()
        btn("복구본 미리 듣기").click()
        expect(dialog.locator(".tool-stop")).to_be_visible()
        btn("복원").click()
        for _ in range(30):
            if state()==dict(takes=1,chunks=0):
                break
            p.wait_for_timeout(125)
        assert state()==dict(takes=1,chunks=0),state()
        print("L03 restored after reload",flush=True)
        if dialog.count():
            close()
        p.get_by_role("button",name="트레이닝",exact=True).click()
        btn("합성 예시 열기").click()
        record()
        record()
        assert state()==dict(takes=3,chunks=0),state()
        print("Two performances",flush=True)
        card=tool("B02")
        shot("feedback")
        card.locator("summary").first.click()
        field=card.get_by_label("시작 (초)",exact=True)
        field.fill("0.2")
        field.press("Tab")
        expected=card.locator("summary").first.text_content()
        p.keyboard.press("Control+k")
        expect(p.locator(".tool-search input")).to_be_focused()
        other=tool("A04")
        assert other.locator("summary").first.text_content()==expected
        btn("즐겨찾기").click()
        expect(btn("즐겨찾기")).to_have_attribute("aria-pressed","true")
        tool("A08")
        btn("이 구간 다시 검출").click()
        expect(btn("이 구간 다시 검출")).to_be_enabled()
        card=tool("G08")
        card.get_by_label("허용 음과 장식음").fill("ornaments")
        btn("+ 현재 구간 저장").click()
        btn("시범선으로 겹치기").click()
        expect(card).to_contain_text("A · ornaments")
        shot("ornaments")
        card=tool("C01")
        expect(btn("차이 모르겠음")).to_be_visible()
        assert "A · " not in card.inner_text()
        btn("▶ A").click()
        btn("차이 모르겠음").click()
        card.get_by_label("이유",exact=True).fill("재확인")
        btn("선택 저장 후 공개").click()
        expect(card).to_contain_text("A · ")
        shot("blind")
        card=tool("C02")
        btn("현재").click()
        btn("이전").click()
        expect(card.locator(".tool-stop")).to_be_visible()
        card=tool("C05")
        card.get_by_label("질문",exact=True).fill("두 번의 시작이 같은가요?")
        with p.expect_download() as dl:
            card.get_by_role("button",name="ZIP").click()
        with zipfile.ZipFile(dl.value.path()) as zipped:
            assert set(zipped.namelist())=={"01.wav","02.wav","question.txt"}
        print("A04 A08 B02 C01 C02 C05 range, blind, switch, clips",flush=True)
        card=tool("B03")
        card.get_by_label("구절",exact=True).fill("next rehearsal")
        btn("복습 예약").click()
        expect(btn("도움 없이 첫 시도")).to_be_disabled()
        card=tool("B07")
        btn("잘 모르겠음").click()
        expect(card.get_by_role("img",name="구간 음정선")).to_be_visible()
        card=tool("E06")
        btn("일괄 계산").click()
        expect(card.locator('pre')).to_contain_text("region/1")
        first_csv=card.locator("pre").inner_text()
        btn("같은 설정으로 재계산").click()
        expect(card.locator("pre")).to_have_text(first_csv)
        card=tool("J04")
        card.get_by_label("개인 메모",exact=True).fill("private check-in")
        card.get_by_role("button",name="+").first.click()
        expect(card.locator(".tool-line")).to_contain_text("private check-in")
        card=tool("K05")
        with p.expect_download() as dl:
            btn("ZIP ↓").click()
        with zipfile.ZipFile(dl.value.path()) as z:
            assert set(z.namelist())=={"voice.wav","share.json"}
            data=json.loads(z.read("share.json"))
            assert set(data)=={"alias","range","voice","video"}
        print("B03 B07 E06 J04 K05 private daily notes, dated review and batch export",flush=True)
        btn("레슨").click()
        dialog.get_by_text("강사 보기 · 레슨부터 열기",exact=True).click()
        card=tool("K01")
        card.get_by_label("공통 목표",exact=True).fill("melody")
        btn("+ 학생").click()
        for index in range(2):
            card.get_by_label("내 기기용 가명",exact=True).nth(index).fill("local-pupil-"+str(index))
            card.get_by_label("기준",exact=True).nth(index).fill("item-"+str(index))
        card.get_by_label("포함 자료 확인").check()
        with p.expect_download() as dl:
            btn("ZIP ↓").click()
        with zipfile.ZipFile(dl.value.path()) as z:
            assert len(z.namelist())==2
            for i,name in enumerate(sorted(z.namelist())):
                contents=z.read(name)
                assert b"private check-in" not in contents and b"local-pupil" not in contents
                assert ("item-"+str(i)).encode() in contents and ("item-"+str(1-i)).encode() not in contents
        card=tool("K02")
        expect(card).to_contain_text("미제출")
        card=tool("K03")
        card.get_by_label("항목과 목적").fill("tone")
        card.get_by_label("평가 기준").fill("legato")
        btn("+").click()
        card.get_by_label("판단 근거").fill("tone-1")
        card.locator(".tool-line").first.get_by_role('button',name="✓").click()
        expect(card).to_contain_text("tone-1")
        card=tool("K04")
        card.get_by_label("시간에 남길 질문").fill("entry-1")
        btn("이 구간에 질문 남기기").click()
        expect(card).to_contain_text("entry-1")
        print("K01 K02 K03 K04 two isolated files, inbox and comments",flush=True)
        for code in ("I07","I08"):
            card=tool(code)
            start=btn("● 촬영 시작")
            expect(start).to_be_disabled()
            card.get_by_label("음성 녹음 및 기기 보관 동의").check()
            expect(start).to_be_disabled()
            card.get_by_label("카메라 촬영 및 기기 보관 동의").check()
            start.click()
            btn("♪ 곡 시작").click()
            p.wait_for_timeout(1050)
            card.get_by_role("button",name="■").first.click()
            layer=card.locator(".tool-line").first
            expect(layer.locator("video")).to_be_visible()
            layer.locator("input[type=checkbox]").check()
            if code=="I07":
                with p.expect_download() as dl:
                    btn("이 촬영본만 사본 저장").click()
                film=Path(tmp)/"test.webm"
                dl.value.save_as(film)
                assert film.stat().st_size>1000
            else:
                expect(layer.locator("video")).to_have_attribute("data-layer","yes")
        card=tool("K07")
        card.locator('input[type=file]').set_input_files(film)
        card.get_by_label("질문 또는 동작").fill("cue-1")
        btn("+ ?").click()
        card.get_by_role("button",name="cue-1").click()
        card.get_by_label("답변",exact=True).fill("answer-1")
        btn("저장하고 계속").click()
        expect(card).to_contain_text("answer-1")
        print("I07 I08 K07 camera and microphone consent, film, layers and timed answer",flush=True)
        card=tool("K06")
        entry=card.locator("input[type=password]")
        password="test-lesson-profile"
        entry.nth(0).fill(password)
        entry.nth(1).fill(password)
        path=Path(tmp)/"copy.stv1"
        with p.expect_download(timeout=12000) as dl:
            btn("보호 백업 저장").click()
        dl.value.save_as(path)
        assert path.read_bytes()[:4]==b"STV1"
        card.locator('input[type=file]').set_input_files(path)
        expect(card).to_contain_text("새 프로필로 복원 · 3")
        btn("화면 잠그기").click()
        expect(p.locator(".studio")).to_have_count(0)
        p.reload()
        p.locator("input[type=password]").fill(password)
        p.keyboard.press("Enter")
        expect(p.locator(".studio")).to_be_visible()
        assert state()==dict(takes=3,chunks=0)
        print("K06 encrypted backup and lock across reload",flush=True)
        card=tool("K06")
        card.locator("input[type=password]").first.fill(password)
        card.locator('input[type=file]').set_input_files(path)
        card.get_by_role("button",name="새 프로필로 복원").click()
        for _ in range(40):
            if state()["takes"]==6:
                break
            p.wait_for_timeout(150)
        assert state()==dict(takes=6,chunks=0),state()
        print("K06 restored separate profile, original recordings retained",flush=True)
        card=tool("L04")
        files=card.locator(".tool-media")
        files.locator("summary").click()
        expect(files.locator(".tool-line")).to_have_count(4)
        files.get_by_role("button",name="삭제 선택").first.click()
        btn("취소").click()
        expect(files.locator(".tool-line")).to_have_count(4)
        files.locator(".tool-line").filter(has_text="test.webm").get_by_role("button",name="삭제 선택").click()
        btn("이 원본 삭제 확인").click()
        expect(files.locator(".tool-line")).to_have_count(3)
        assert state()==dict(takes=6,chunks=0)
        print("L04 cancel and remove selected video only",flush=True)
        assert not errors,errors
        p.context.close()
        p, rec, dialog = new_profile()
        p.locator(".studio").wait_for()
        p.get_by_role("button",name="트레이닝",exact=True).click()
        btn("합성 예시 열기").click()
        record()
        record()
        p.keyboard.press("Control+k")
        btn("레슨").click()
        dialog.get_by_text("강사 보기 · 레슨부터 열기",exact=True).click()
        # The same generated file can be imported as a stem. No real audio or EGG is used.
        card=tool("D03")
        card.get_by_label("잘된 소절").fill("melody-A")
        btn("0 · 편함").click()
        expect(card).to_contain_text("편했다고 남긴 키")
        card.get_by_label("공연용").check()
        expect(card).not_to_contain_text("편했다고 남긴 키")
        card=tool("D05")
        expect(card).to_contain_text("2음 / 2회")
        card=tool("D07")
        btn("↘").click()
        card.locator("button").filter(has_text="+ ").first.click()
        expect(card.locator(".tool-line").first).to_contain_text("강사")
        card=tool("E01")
        card.get_by_role("combobox",name="모음").select_option("い")
        expect(card).not_to_contain_text("…", timeout=12000)
        card=tool("E03")
        card.get_by_label("기법 이름").fill("technique-a,technique-b")
        for mark in ("+", "−", "?"):
            btn(mark).click()
            btn("+ 예시").click()
        expect(card.locator(".tool-line")).to_have_count(3)
        card=tool("E08")
        upload=card.locator("input[type=file]")
        expect(upload).to_be_disabled()
        card.get_by_role("checkbox").check()
        upload.set_input_files(tone)
        expect(card).to_contain_text("서로 다른 두 채널")
        stereo=Path(tmp)/"stereo.wav"
        with wave.open(str(stereo),"wb") as f:
            f.setparams((2,2,44100,0,"NONE","PCM"))
            f.writeframes(b"".join(struct.pack("<hh",int(7600*math.sin(i*0.05)),int(7600*math.cos(i*0.05))) for i in range(44100)))
        upload.set_input_files(stereo)
        expect(card.locator("polyline")).to_have_count(2)
        card.get_by_label("EGG × −1").check()
        card.get_by_label("EGG Δ ms").fill("10")
        card.get_by_label("EGG Δ ms").press("Tab")
        print("D03 D05 D07 E01 E03 E08 personal keys, pitch history, candidates and artificial channels",flush=True)
        for code in ("H02","H03"):
            card=tool(code)
            card.get_by_label("파트 이름").fill("stem-"+code)
            card.locator("input[type=file]").set_input_files(tone)
            volume=card.get_by_label("stem-"+code)
            expect(volume).to_have_value("1")
            btn("끄기").click()
            expect(volume).to_have_value("0")
            btn("켜기").click()
            expect(volume).to_have_value("1")
        card=tool("H07")
        expect(btn("−4 ♩").first).to_be_visible()
        card=tool("H08")
        card.get_by_label("버전 이름").fill("version-A")
        btn("+ 현재 버전 보관").click()
        expect(card.locator(".tool-line").first).to_contain_text("version-A")
        card=tool("I01")
        approve=card.get_by_role("checkbox")
        approve.first.check()
        expect(btn("● 두 입력 따로 녹음")).to_be_disabled()
        approve.nth(1).check()
        expect(btn("● 두 입력 따로 녹음")).to_be_enabled()
        card=tool("I06")
        card.get_by_label("멘트·준비·휴식 (초)").fill("14")
        card.get_by_label("곡 시작 큐").fill("cue-Z")
        btn("+ 멜로디 워밍업").click()
        expect(card.locator(".tool-line").first).to_contain_text("+14s")
        expect(card.locator(".tool-line").first).to_contain_text("cue-Z")
        for code in ("J01","J02"):
            card=tool(code)
            btn("단계 건너뛰기").click()
            expect(card.get_by_role("combobox",name="단계")).to_have_value("1")
            card.get_by_label("무성 단계").check()
            btn("▶ 10s").click()
            card.get_by_role("button").filter(has_text="■ ").first.click()
        card=tool("J08")
        card.locator("button").filter(has_text="● ").first.click()
        card.locator("button").filter(has_text="■ ").first.click()
        card=tool("L06")
        card.get_by_label("발판 키 코드").fill("KeyP")
        card.get_by_label("소리 없는 화면 신호").check()
        card.get_by_label("발판 사용").check()
        card.get_by_label("≥ 600 ms").select_option("stop")
        tool("L05")
        card=tool("L06")
        expect(card.get_by_label("≥ 600 ms")).to_have_value("stop")
        expect(card.get_by_label("소리 없는 화면 신호")).to_be_checked()
        print("H02 H03 H07 H08 I01 I06 J01 J02 J08 L06 stems, versions, consent, stage timers and pedal configuration", flush=True)
        card=tool("I04")
        btn("악보 추가 · MIDI / MusicXML").click()
        expect(dialog.locator("input[accept*='.musicxml']")).to_be_focused()
        btn("빈 악보에서 시작").click()
        btn("성부 복제").click()
        card=tool("I04")
        parts=card.locator("button").filter(has_text="ZIP ↓")
        expect(parts).to_have_count(2)
        with p.expect_download() as part:
            parts.first.click()
        with zipfile.ZipFile(part.value.path()) as z:
            assert set(z.namelist())=={"01-entry.wav","02-focus.wav","03-all.wav","04-minus.wav"}
            assert all(z.read(name)[:4]==b"RIFF" for name in z.namelist())
        card=tool("F06")
        btn("+ A").click()
        btn("+ B").click()
        btn("A").click()
        expect(card).to_contain_text("↻")
        card=tool("F05")
        btn("시간 가사 추가 · LRC").click()
        lrc=Path(tmp)/"line.lrc"
        lrc.write_text("[00:00.20]きょう\n[00:01.00]きょう\n")
        dialog.locator("input[accept*='.lrc']").set_input_files(lrc)
        p.wait_for_timeout(400)
        card=tool("F05")
        card.get_by_label("허용 발음").fill("きょー")
        btn("+ きょー").click()
        expect(btn("きょー")).to_be_visible()
        matches=card.get_by_role("checkbox", name="きょう",exact=False)
        expect(matches).to_have_count(2)
        matches.first.check()
        expect(matches.last).not_to_be_checked()
        btn("체크한 곳에만 적용").click()
        p.wait_for_timeout(450)
        card=tool("C04")
        card.locator("summary").first.click()
        end=card.locator("input[type=number]").nth(1)
        end.fill("0.8")
        end.press("Tab")
        expect(card.locator(".tool-line")).to_have_count(2)
        card=tool("I05")
        card.get_by_label("내 역할").fill("verse-B")
        expect(btn("● 프롬프터로 녹음")).to_be_enabled()
        print("I04 I05 F05 F06 C04 score entry, four part files, pronunciation, repetitions and prompter",flush=True)
        card=tool("C07")
        card.locator("summary").first.click()
        start=card.locator("input[type=number]").first
        start.fill("0.3")
        start.press("Tab")
        card.locator("button").filter(has_text="● ").first.click()
        expect(btn("이전 테이크와 조합")).to_be_visible(timeout=14000)
        btn("이전 테이크와 조합").click()
        expect(btn("조합본")).to_be_visible()
        card=tool("B06")
        btn("● 편한 지속음").click()
        expect(p.locator(".recording.record-btn")).to_be_visible(timeout=10000)
        p.wait_for_timeout(1250)
        rec.click()
        expect(dialog.locator('[data-tool="B06"]')).to_be_visible()
        expect(dialog.locator('[data-tool="B06"]')).to_contain_text("→")
        print("C07 B06 punch comp, first voice recording and return",flush=True)
        assert not errors, errors
    except Exception:
        shot("failure")
        print(errors,p.locator("body").inner_text()[-650:],flush=True)
        raise
    finally:
        b.close()
