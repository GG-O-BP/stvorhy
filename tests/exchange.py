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

    example = Path("public/readings/it_it.wav")

    def field(n):
        return page.locator("dialog").get_by_label(n, exact=True)

    def switch(name):
        click("수강생 전환")
        page.locator("dialog .list-row").filter(has_text=name).first.click()
        click("과제·레슨")

    click("트레이닝")
    click("합성 예시 열기")
    click("구간·반복")
    fill("시작", "0.25")
    fill("끝", "1.55")
    click("이 구간 연습")
    click("과제·레슨")
    fill("목표", "응답을 이번 구간에 연결")
    page.get_by_text("마디·시범·재도전과 교재", exact=True).click()
    field("재도전").select_option(label="한 번만 확인")
    field("과제 도움").select_option(label="첫 음만")
    field("과제에 붙일 강사 영상·음성").set_input_files(example)
    click("현재 조건으로 과제 저장")
    task = save("과제 파일 저장")
    read(task)
    click("새 수강생으로 복원")
    expect(page.locator(".inline-message")).to_contain_text("받은 과제")
    switch("받은 과제")
    page.locator("summary").filter(has_text="강사 자료").click()
    expect(page.locator("article .clip-transport").first).to_be_visible()
    click("과제 열기")
    click("과제 1회 부르기")
    expect(page.locator(".coach-tabs")).to_be_visible(timeout=16000)
    click("레슨과 과제 제출")
    fill("학생 질문", "끝에서 어떻게 읽을까요")
    click("이 기기에 제출")
    field("제출 파일에만 붙일 음성·영상").set_input_files(example)
    submitted = save("제출 파일 저장")
    close()
    expect(button("확인 완료")).to_be_disabled()
    click("과제·레슨")
    switch("내 연습")
    read(submitted)

    def stored_keys():
        return page.evaluate("""async()=>{
          const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('stvorhy',1);q.onsuccess=()=>resolve(q.result);q.onerror=reject})
          const stores=Array.from(db.objectStoreNames)
          const tx=db.transaction(stores,'readonly')
          const keys=await Promise.all(stores.map(s=>new Promise(r=>{const q=tx.objectStore(s).getAllKeys();q.onsuccess=()=>r(q.result)})))
          db.close()
          return keys
        }""")

    before = stored_keys()
    page.evaluate("""()=>{
        window.saved=Storage.prototype.setItem
        Storage.prototype.setItem=function(k,v){if(k.includes("stvorhy-coach-v1/내 연습"))throw Error("quota");return saved.apply(this,[k,v])}
    }""")
    click("현재 수강생 과제에 제출본 연결")
    expect(page.locator(".inline-message")).to_contain_text("저장하지 못했습니다")
    expect(button("제출본 열기")).to_have_count(0)
    expect(button("현재 수강생 과제에 제출본 연결")).to_be_enabled()
    assert stored_keys() == before
    page.evaluate("()=>{Storage.prototype.setItem=window.saved}")
    click("현재 수강생 과제에 제출본 연결")
    expect(page.locator("article .clip-transport:visible")).to_have_count(1)
    fill("강사 피드백", "다시 읽어 보세요")
    click("답변 저장")
    field("답변 파일에만 붙일 음성·영상").set_input_files(example)
    response = save("피드백 파일 저장")
    switch("받은 과제")
    read(response)
    click("현재 제출본에 답변 연결")
    expect(page.locator("article .clip-transport:visible")).to_have_count(1)
    expect(page.locator("dialog")).to_contain_text("다시 읽어 보세요")
    page.locator("summary").filter(has_text="과제 관리").click()
    click("제출본 없이 과제 복사")
    expect(button("과제 열기")).to_have_count(2)
    expect(button("제출본 열기")).to_have_count(1)
    assert not errors, errors
    print(
        "Explicit voice attachment on all 3 trips, one-shot gate and copy without submission OK"
    )
    browser.close()
