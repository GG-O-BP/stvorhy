"""An isolated lesson with a fake microphone, camera and no external requests."""

import os
import shutil
import tempfile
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
        viewport={"width": 1380, "height": 910},
        permissions=["microphone", "camera"],
        service_workers="block",
    )
    page.set_default_timeout(5000)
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

    def read(path):
        expand(page, "선택 백업과 복원")
        page.locator('input[accept=".stv"]').set_input_files(path)

    click("트레이닝")
    shot("training")
    click("합성 예시 열기")
    click("오늘")
    expand(page, "오늘의 목표")
    fill("한 가지 바꿔 볼 소리", "후렴 첫 모음")
    fill("연습 시간 (분)", "15")
    assert book()["minutes"] == 15
    shot("today")
    if os.getenv("STVORHY_TRAINING_ONLY") != "1":
        expand(page, "입력 점검")
        click("4초 지연 측정")
        expect(page.locator(".coach-tabs")).to_be_visible(timeout=10000)
        expect(page.locator(".inline-message")).to_contain_text("신호")
    click("훈련")
    shot("train")
    expand(page, "청음과 따라 부르기")
    click("새 문제 듣기")
    click("높다")
    assert book()["ear"]["done"] == 1
    expand(page, "건반으로 음형 만들기")
    click("교재에 저장")
    assert book()["patterns"][0]["score"].startswith("0 7")
    click("곡 연습")
    fill("시작", "0.3")
    fill("끝", "1.65")
    click("구간 저장")
    assert book()["sections"][0]["range"] == [0.3, 1.65]
    click("이 구간 연습")
    click("구간·반복")
    click("강사 시범 녹음")
    expect(page.locator(".run-status")).to_be_hidden(timeout=15000)
    expect(page.locator(".toast")).to_contain_text("저장")
    click("음형·청음")
    click("이 화면의 도구 찾기")
    expect(page.locator(".coach-index")).to_be_visible()
    shot("index")
    page.locator(".coach-index").get_by_text("건반으로 음형 만들기").click()
    expect(page.get_by_role("heading", name="건반으로 음형 만들기")).to_be_in_viewport()
    fill("녹음 횟수", "2")
    fill("사이 휴식 (초)", "0")
    click("시범 → 내 차례")
    expect(page.locator(".run-status")).to_contain_text("시범 듣기")
    expect(page.locator(".coach-tabs")).to_be_visible(timeout=24000)
    expect(button("직전 듣기")).to_be_visible()
    expect(button("시범 듣기")).to_be_visible()
    shot("review")
    expand(page, "분석 기준 수정")
    click("선택 범위에 적용")
    expect(button("수정 취소")).to_be_visible()
    click("수정 취소")
    fill("이 구간에서 들은 차이", "끝음 비교")
    click("메모 저장")
    click("음성 코멘트 녹음")
    page.wait_for_timeout(650)
    click("음성 녹음 중 · 중지")
    expect(page.locator("dialog .clip-transport")).to_be_visible()
    click("첨부 음성 재생")
    page.wait_for_function("document.querySelector('dialog audio').currentTime>0.04")
    click("공연 영상 녹화")
    page.wait_for_timeout(800)
    click("영상 녹화 중 · 중지")
    expect(page.locator("article video")).to_be_visible()
    click("영상의 지금 위치에 표시")
    click("영상 0.5×")
    assert page.locator("article video").evaluate("e=>e.playbackRate===.5")
    click("현재 프레임을 구간 시작에 맞추기")
    assert "sync" in book()["comments"][0]
    click("강사 평가표 열기")
    click("구간 평가 저장")
    assert book()["marks"][0]["genre"] == "팝"
    click("레슨")
    expand(page, "포트폴리오와 세트리스트")
    click("세트에 추가")
    click("무대 보기")
    click("무대 재생")
    expect(button("무대 일시 정지")).to_be_visible()
    click("세트 종료")
    page.locator(".coach-tabs").get_by_text("오늘", exact=True).click()
    page.locator("summary").filter(has_text="연습 달력").click()
    fill("다음에 부를 대목", "첫 도약")
    button("월 대표").first.click()
    assert book()["journal"][0]["take"]
    shot("journal")
    click("레슨")
    page.get_by_text("강사 보기 · 레슨부터 열기", exact=True).click()
    expand(page, "개인 레슨 계획")
    fill("강사 개인 메모 · 과제 파일에서 제외", "excluded-secret")
    fill("목표", "후렴 첫 모음")
    fill("횟수", "1")
    click("현재 조건으로 과제 저장")
    expect(button("과제 열기")).to_be_visible()
    shot("lessons")
    task = save("과제 파일 저장")
    assert b"excluded-secret" not in task.read_bytes()
    click("과제 열기")
    click("과제 1회 부르기")
    expect(page.locator(".run-status")).to_contain_text("시범 듣기")
    expect(button("레슨과 과제 제출")).to_be_visible(timeout=12000)
    click("레슨과 과제 제출")
    expand(page, "강사 시범과 교재")
    page.get_by_text("과제 양식 만들기", exact=True).click()
    fill("교재 양식 이름", "첫 수업")
    fill("공통 연습 지시", "세 번째 음까지 연결")
    click("양식 보관")
    sheet = save("개인 녹음 없이 교재 저장")
    assert sheet.stat().st_size < 10000 and b"excluded-secret" not in sheet.read_bytes()
    assert "세 번째 음까지 연결".encode() in sheet.read_bytes()
    assert "후렴 첫 모음".encode() not in sheet.read_bytes()
    click("양식 삭제")
    read(sheet)
    click("음형과 과제 양식을 내 교재에 추가")
    expect(button("현재 구간에 양식 적용")).to_be_visible()
    assert len(book()["templates"]) == 1
    fill("학생 질문", "음 길이")
    click("이 기기에 제출")
    result = save("제출 파일 저장")
    assert b"excluded-secret" not in result.read_bytes()
    read(result)
    click("현재 수강생 과제에 제출본 연결")
    expect(button("현재 수강생 과제에 제출본 연결")).to_be_hidden()
    fill("강사 피드백", "앞 음부터")
    click("답변 저장")
    assert book()["tasks"][0]["reply"] == "앞 음부터"
    feedback = save("피드백 파일 저장")
    assert (
        feedback.stat().st_size < 10000
        and b"excluded-secret" not in feedback.read_bytes()
    )
    read(feedback)
    click("현재 제출본에 답변 연결")
    expect(button("현재 제출본에 답변 연결")).to_be_hidden()
    assert book()["tasks"][0]["replies"][-1]["reply"] == "앞 음부터"
    backup = save("선택 백업 저장")
    assert b"excluded-secret" not in backup.read_bytes()
    read(backup)
    click("새 수강생으로 복원")
    expect(page.locator(".inline-message")).to_contain_text("복원한 연습")
    read(task)
    click("새 수강생으로 복원")
    expect(page.locator(".inline-message")).to_contain_text("받은 과제")
    assert (
        page.evaluate(
            "JSON.parse(localStorage.getItem('stvorhy-coach-v1/받은 과제')).privateNote"
        )
        == ""
    )
    close()
    click("구간·반복")
    fill("녹음 횟수", "2")
    fill("사이 휴식 (초)", "0")
    fill("회당 속도 변화 (%)", "5")
    click("연속 녹음 시작")
    expect(page.locator(".coach-tabs")).to_be_visible(timeout=15000)
    close()
    expect(page.locator(".speed")).to_contain_text("1.05")
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_title("한 음 확대경", exact=True).click()
    expect(page.locator(".lens")).to_be_visible()
    shot("mobile-lens")
    click("테이크 복습")
    shot("mobile-review")
    click("곡 연습")
    shot("mobile-song")
    expand(page, "표현과 실전")
    click("화면 숨김 완주")
    expect(page.locator(".stage-mode")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".stage-mode")).to_be_hidden()
    assert not errors, errors
    browser.close()
    print(
        "Teacher, response loop, assessment, media, privacy, task, backup and stage OK"
    )
