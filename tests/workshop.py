import os
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    shots = Path(os.getenv("STVORHY_SHOTS", tmp))
    p = b.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844},
        permissions=["microphone"],
        service_workers="block",
    )
    p.set_default_timeout(9000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.locator("dialog").get_by_label(n, exact=True)

    def num(n, x):
        field(n).fill(str(x))
        p.keyboard.press("Tab")

    def book():
        return p.evaluate(
            "JSON.parse(localStorage.getItem('stvorhy-coach-v1/내 연습'))"
        )

    def rows():
        return p.evaluate(
            """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result))}"""
        )

    def summary(n):
        p.locator("summary").filter(has_text=n).click()

    def snap(where, n):
        p.locator(where).first.evaluate("e=>e.scrollIntoView({block:'center'})")
        p.wait_for_timeout(230)
        p.screenshot(path=shots / (n + ".png"))

    btn("오늘").click()
    expand(p, "오늘의 목표")
    num("연습 시간 (분)", 4)
    assert p.locator(".lesson-path .course-line button").count() == 2
    summary("과정 편집")
    btn("＋ 비브라토").click()
    btn("단계 앞으로").click()
    field("선택한 단계의 지시").fill("곡 끝 진동 확인")
    btn("이 단계 완료").click()
    assert book()["course"]["days"][0]["steps"][1]["drill"] == 5
    assert book()["course"]["days"][0]["done"] == [1]
    summary("과정 편집")
    summary("가수와 먼저 부르기")
    btn("과정 시범 재생").click()
    p.wait_for_function("document.querySelector('.lesson-path audio')?.currentTime>.1")
    btn("과정 시범 일시정지").click()
    p.get_by_label("과정 시범 재생 위치").press("End")
    assert p.locator(".lesson-path audio").evaluate("e=>e.duration-e.currentTime<0.05")
    btn("과정 시범 기기 기본 조작부").click()
    expect(p.locator(".lesson-path audio")).to_be_visible()
    btn("과정 시범 기기 기본 조작부").click()
    p.get_by_label("과정 시범 재생 위치").press("Home")
    snap(".lesson-path", "course")
    summary("가수와 먼저 부르기")
    summary("영상 수업")
    film = p.locator(".workshop-film video")
    expect(film).to_be_visible(timeout=20000)
    expect(field("시범 대목")).to_have_value("허밍으로 내려오기")
    btn("수업 영상 재생").click()
    p.wait_for_function(
        "document.querySelector('.workshop-film video').currentTime>71.15"
    )
    btn("수업 영상 멈춤").click()
    assert film.evaluate("e=>e.paused && e.videoWidth===640 && e.duration>513")
    field("시범 대목").select_option(label="말과 노래의 모음")
    btn("이 대목 반복").click()
    btn("수업 영상 재생").click()
    p.wait_for_function(
        "document.querySelector('.workshop-film video').currentTime>261.4"
    )
    film.evaluate("e=>e.currentTime=282.6")
    p.wait_for_function(
        "document.querySelector('.workshop-film video').currentTime<262"
    )
    btn("수업 영상 멈춤").click()
    snap(".workshop-film", "film")
    summary("영상 수업")
    expect(film).to_have_count(0)
    p.reload()
    # The passage and pre-roll checks below need a timed guide and backing.
    btn("트레이닝").click()
    btn("합성 예시 열기").click()
    btn("오늘").click()
    assert "✓" in p.locator(".lesson-path .course-line button").nth(1).inner_text()
    btn("레슨").click()
    expand(p, "수업 시간 기록")
    p.locator(".course-line button").first.click()
    p.wait_for_timeout(850)
    btn("시간 일시 정지").click()
    btn("수업 시간 저장").click()
    assert book()["classes"][0]["values"][0] > 0.7
    btn("훈련").click()
    expand(p, "나의 음정 기억법")
    summary("곡으로 간격 기억하기")
    btn("작은별 · 첫 도약　7반음").click()
    field("곡과 떠올릴 대목").fill("다섯도 기억")
    btn("기억 목록에 저장").click()
    assert book()["cues"][0]["notes"][:2] == [60, 67]
    expand(p, "건반으로 음형 만들기")
    field("지정한 조에서 방향 전환").check()
    btn("교재에 저장").click()
    assert book()["patterns"][0]["turn"] == 3
    expand(p, "합성 음색 실험")
    btn("A 다음 B 듣기").click()
    snap(".harmonics", "synthesis")
    assert p.locator(".harmonics rect").count() > 55
    assert p.locator(".harmonics").bounding_box()["height"] > 95
    btn("합성 중지").click()
    btn("A · B · 숨긴 소리 X 듣기").click()
    expect(btn("X는 A")).to_be_visible()
    btn("X만 다시 듣기").click()
    btn("X는 A").click()
    expect(p.locator(".abx-listen [role=status]")).to_contain_text("X는 ")
    expect(btn("X는 B")).to_have_count(0)
    snap(".abx-listen", "abx")
    btn("합성 중지").click()
    btn("곡 연습").click()
    num("시작", 1.2)
    num("끝", 2.45)
    btn("이 구간 연습").click()
    btn("구간·반복").click()
    num("마지막 회 속도 (%)", 90)
    assert float(field("회당 속도 변화 (%)").input_value()) == -5
    num("녹음 횟수", 1)
    num("준비 박", 0)
    num("녹음 전 반주 (박)", 2)
    p.evaluate(
        """()=>{const start=AudioBufferSourceNode.prototype.start;window.scheduled=[];AudioBufferSourceNode.prototype.start=function(...args){scheduled.push([this.buffer.duration,...args]);return start.apply(this,args)}}"""
    )
    btn("연속 녹음 시작").click()
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=13000)
    item = rows()[0]
    scheduled = p.evaluate("scheduled")
    assert (
        abs(item["seconds"] - 1.25) < 0.08
        and abs(item["conditions"]["range"][0] - 1.2) < 0.01
    ), item
    assert any(x[0] > 1.9 for x in scheduled), scheduled
    print("pre-roll", scheduled[:2], "capture", item["conditions"]["range"], flush=True)
    btn("반주·시범 유입 확인").click()
    summary("자동 음표 경계 편집")
    num("음표 시작 (초)", 1.2)
    num("음표 끝 (초)", 2.45)
    btn("한 음으로 재평가").click()
    p.wait_for_timeout(450)
    assert rows()[0]["edits"][-1]["action"] == "목표 음표"
    btn("수정 취소").click()
    p.wait_for_timeout(250)
    assert not rows()[0]["edits"]
    p.locator(".coach-tabs").get_by_text("오늘", exact=True).click()
    expand(p, "말소리 목표")
    num("위쪽 목표 Hz", 340)
    btn("목표 띠를 보며 말하기 녹음").click()
    expect(p.locator(".speech-level")).to_contain_text("340")
    p.wait_for_timeout(1850)
    p.screenshot(path=shots / "spoken.png")
    p.locator(".run-status").get_by_text("중지").click()
    p.wait_for_function(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result.some(x=>x.conditions.speech)))}"""
    )
    btn("테이크 복습").click()
    expect(p.get_by_text("말소리 녹음 결과", exact=True)).to_be_visible()
    assert not errors, errors
    print(
        "Course, activity clock, synthesis, interval cues and target speech OK",
        flush=True,
    )
    b.close()
