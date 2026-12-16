"""Pair two clean users, play a live lesson, skip count-in and edit takes."""

import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    second = pw.chromium.launch(
        executable_path=shutil.which("chromium") or shutil.which("google-chrome"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    errors = []

    def btn(p, label):
        return p.get_by_role("button", name=label, exact=True)

    def field(p, label):
        return p.locator("dialog").get_by_label(label, exact=True)

    def page(w, instance):
        p = instance.new_page(
            locale="ko-KR",
            permissions=["microphone"],
            viewport={"width": w, "height": 800},
            service_workers="block",
        )
        p.set_default_timeout(11000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(
            """window.voiced=[];const start=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(...args){voiced.push(this.frequency.value);return start.apply(this,args)}"""
        )
        p.goto(url)
        btn(p, "음형·청음").click()
        btn(p, "이 화면의 도구 찾기").click()
        p.locator(".coach-index").get_by_text("건반으로 음형 만들기").click()
        expect(p.locator(".grand button")).to_have_count(88)
        assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        return p

    a = page(390, b)
    z = page(1280, second)
    if os.getenv("STVORHY_SHOTS"):
        a.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "keys.png")
    btn(a, "비우기").click()
    for note in ["A0", "C8"]:
        btn(a, note + " 위치").click()
        btn(a, note + " 건반").click()
    expect(field(a, "음형")).to_have_value("-39 48")
    pat = None
    if os.getenv("STVORHY_TRAINING_ONLY") != "1":
        for p in (a, z):
            p.locator(".concert summary").click()
        btn(a, "초대 코드 만들기").click()
        for p, r in [(a, z), (z, a)]:
            p.wait_for_function(
                "document.querySelector('.concert [role=status]').innerText.length>0"
            )
            print(p.locator(".concert [role=status]").inner_text(), flush=True)
            txt = field(p, "내 건반 코드").input_value()
            assert txt.startswith("음표1-")
            field(r, "상대 건반 코드").fill(txt)
            btn(r, "코드 연결").click()
        for p in [a, z]:
            expect(p.locator(".concert [role=status]")).to_contain_text(
                "건반 연결됨", timeout=14000
            )
        btn(a, "시범 듣기 전달").click()
        expect(z.locator(".live-cues strong")).to_contain_text("상대 · 시범 듣기")
        btn(z, "내 차례 완료 전달").click()
        expect(a.locator(".live-cues strong")).to_contain_text("상대 · 내 차례 완료")
        field(a, "교대 BPM").fill("200")
        a.keyboard.press("Tab")
        btn(a, "교대 연습 제안").click()
        expect(z.locator(".cue-stage")).to_contain_text("상대의 제안")
        expect(z.locator(".cue-stage")).to_contain_text("200 BPM")
        expect(a.locator(".cue-stage")).to_contain_text("상대 수락 대기")
        btn(z, "수락하고 함께 시작").click()
        for p in [a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("시범 듣기")
            assert p.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        if os.getenv("STVORHY_SHOTS"):
            a.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "live-class.png")
        for p in [a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("내 차례 · 반주")
        btn(z, "양쪽 재생 중지").click()
        for p in [a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("수업 연습 중지")
        btn(z, "교대 연습 제안").click()
        btn(a, "교대 제안 취소").click()
        for p in [a, z]:
            expect(p.locator(".cue-stage")).to_contain_text("수업 연습 중지")
        btn(z, "연주 길이와 쉼 기록").click()
        for note in ["C4", "E4"]:
            btn(a, "C4 위치").click()
            btn(a, note + " 건반").click(delay=210)
            z.wait_for_timeout(400)
        btn(z, "연주를 음형에 적용").click()
        pat = field(z, "음형").input_value()
        assert pat.startswith("0:") and "-:" in pat and "4:" in pat, pat
        hz = z.evaluate("voiced")
        assert any(abs(x - 261.63) < 0.5 for x in hz) and any(
            abs(x - 329.63) < 0.5 for x in hz
        ), hz
        btn(a, "건반 연결 해제").click()
        expect(z.locator(".concert [role=status]")).to_contain_text("종료")
    z.close()

    btn(a, "닫기").click()
    # Free practice has no timeline until audio is loaded.
    btn(a, "트레이닝").click()
    btn(a, "합성 예시 열기").click()
    btn(a, "구간·반복").click()
    for name, n in [("시작", ".25"), ("끝", "1.6")]:
        field(a, name).fill(n)
        a.keyboard.press("Tab")
    btn(a, "이 구간 연습").click()
    btn(a, "음형·청음").click()
    for name, n in [("녹음 횟수", "1"), ("준비 박", "8")]:
        field(a, name).fill(n)
        a.keyboard.press("Tab")
    btn(a, "시범 → 내 차례").click()
    btn(a, "건너뛰기").click()
    btn(a, "준비 생략").click()
    expect(a.locator(".coach-tabs")).to_be_visible(timeout=4800)
    rows = a.evaluate(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result))}"""
    )
    assert len(rows) == 1 and abs(rows[0]["seconds"] - 1.35) < 0.15, rows
    btn(a, "훈련").click()
    field(a, "녹음 횟수").fill("3")
    a.keyboard.press("Tab")
    field(a, "준비 박").fill("0")
    a.keyboard.press("Tab")
    btn(a, "연속 녹음 시작").click()
    expect(a.locator(".coach-tabs")).to_be_visible(timeout=10000)
    btn(a, "테이크 파형 열기").click()
    expect(a.locator(".comp-stack svg")).to_have_count(4)

    def num(n, x):
        field(a, n).fill(str(x))
        a.keyboard.press("Tab")

    num("편집 시작", 0.32)
    num("편집 끝", 1.44)
    btn(a, "시도 1 넣기").click()
    num("편집 시작", 0.62)
    num("편집 끝", 1.10)
    btn(a, "시도 2 넣기").click()
    expect(a.locator(".comp-cut")).to_have_count(3)
    btn(a, "편집 취소").click()
    expect(a.locator(".comp-cut")).to_have_count(1)
    btn(a, "시도 2 넣기").click()
    if os.getenv("STVORHY_SHOTS"):
        a.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "comp.png")
    with a.expect_download() as dl:
        btn(a, "편집본 WAV").click()
    import wave

    with wave.open(str(dl.value.path()), "rb") as f:
        assert abs(f.getnframes() / f.getframerate() - 1.12) < 0.01
    btn(a, "닫기").click()
    btn(a, "레슨 기록").click()
    expect(a.locator("dialog .record")).to_have_count(4)
    r = a.locator("dialog .record").first
    r.locator("summary").first.click()
    r.get_by_label("시도 이름").fill("다시 듣기")
    r.get_by_label("폴더 경로").fill("내 수업 / 후렴")
    btn(a, "녹음 정보 저장").click()
    field(a, "연습 폴더").select_option(label="내 수업")
    expect(a.locator("dialog .record")).to_have_count(1)
    expect(a.locator("dialog .record")).to_contain_text("다시 듣기")
    assert not errors, errors
    if pat is None:
        print("88 keys, comp editing, skip count and folder OK")
    else:
        print(
            "88 keys, peer note playback, timing, disconnect and skip count into one take OK",
            pat,
        )
    second.close()
    b.close()
