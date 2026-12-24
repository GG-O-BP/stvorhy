"""Exercise local teacher and student submission revisions with synthetic takes."""

import hashlib
import json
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

    def read(path):
        expand(page, "선택 백업과 복원")
        page.locator('input[accept=".stv"]').set_input_files(path)

    def field(n):
        return page.locator("dialog").get_by_label(n, exact=True)

    def switch(name):
        click("수강생 전환")
        page.locator("dialog .list-row").filter(has_text=name).first.click()
        click("과제·레슨")

    click("트레이닝")
    click("합성 예시 열기")
    click("과제·레슨")
    fill("목표", "후렴 끝의 모음")
    click("현재 조건으로 과제 저장")
    expect(button("과제 열기")).to_be_visible()
    task = book()["tasks"][0]
    page.evaluate(
        """async (task)=>{
        const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('stvorhy',1);q.onsuccess=()=>resolve(q.result);q.onerror=reject})
        const tx=db.transaction(['audio','index'],'readwrite')
        const created=Date.now()
        for(let i=0;i<3;i++){
          const id='student-'+i
          const length=(i+1)*44100
          const student={start:0,samples:Float32Array.from({length},(_,j)=>.1*Math.sin(2*Math.PI*(330+i*55)*j/44100)),frames:[]}
          const song={uid:task.source,name:'세 번 부르기',kind:'트레이닝',duration:15,student}
          const summary={id,offset:0,profile:'내 연습',role:'수강생',low:60,high:70,title:song.name,alias:'비공개별명'+i,source:task.source,goal:'숨겨진목표',created:created+i*2000,seconds:i+1,match:null,notes:[{t:.3,text:'비공개레슨노트'}],taskId:task.id,conditions:{key:task.key,tempo:task.tempo,gate:-50,latency:0,device:'my-private-device',a4:440,bpm:96,checked:true,range:[0,i+1],guide:.5,backing:0,freeTime:false,intent:'따라 부르기'}}
          tx.objectStore('index').put(summary,id)
          tx.objectStore('audio').put(song,id)
        }
        const key='stvorhy-coach-v1/내 연습'
        const b=JSON.parse(localStorage.getItem(key))
        b.comments=[{id:'remark',take:'student-0',range:[0,.5],author:'강사',text:'비공개텍스트코멘트'}]
        b.marks=[{take:'student-0',range:[0,.5],genre:'발라드',purpose:'비공개평가',grades:['확인']}]
        b.privateNote='비공개강사메모'
        localStorage.setItem(key,JSON.stringify(b))
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
    }""",
        task,
    )

    def refresh():
        page.reload()
        click("과제·레슨")
        expect(button("이 기기에 제출")).to_be_visible()

    refresh()
    representative = page.get_by_role("combobox", name="대표본 선택")
    representative.select_option("student-1")
    fill("학생 질문", "첫 번째 질문")
    click("이 기기에 제출")
    fill("강사 피드백", "첫 번째 답변")
    click("답변 저장")
    representative.select_option("student-0")
    fill("학생 질문", "두 번째 질문")
    button("제출 파일 저장").evaluate("e=>e.scrollIntoView({block:'center'})")

    def contents(path):
        raw = path.read_bytes()
        size = int.from_bytes(raw[32:36], "big")
        return json.loads(raw[36 : 36 + size])

    expect(button("제출 파일 저장")).to_be_disabled()
    expect(button("피드백 파일 저장")).to_be_disabled()
    shot("new-submission")
    click("제출한 내용으로")
    expect(representative).to_have_value("student-1")
    expect(field("학생 질문")).to_have_value("첫 번째 질문")
    click("대표본 미리 듣기")
    expect(page.locator(".take-listen .clip-transport")).to_be_visible()
    page.wait_for_function("document.querySelector('.take-listen audio')?.duration===2")
    page.locator(".submission-desk").evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("new-preview")
    click("미리 듣기 닫기")
    old = save("피드백 파일 저장")
    representative.select_option("student-0")
    fill("학생 질문", "두 번째 질문")
    click("이 기기에 제출")
    expect(button("제출 파일 저장")).to_be_enabled()
    packet = save("제출 파일 저장")
    info = contents(packet)
    sent = info["book"]["tasks"][0]
    assert sent["submission"] == "student-0" and sent["question"] == "두 번째 질문"
    assert not sent.get("prior") and not sent.get("replies")
    assert [x["summary"]["id"] for x in info["entries"]] == ["student-0"]
    for text in [
        "비공개강사메모",
        "비공개레슨노트",
        "비공개별명",
        "my-private-device",
        "첫 번째 질문",
        "첫 번째 답변",
        "숨겨진목표",
        "student-1",
        "student-2",
    ]:
        assert text.encode() not in packet.read_bytes(), text
    print("Submission bytes", packet.stat().st_size, flush=True)
    assert packet.stat().st_size < 220000
    assert book()["tasks"][0]["prior"][0]["take"] == "student-1"
    fill("강사 피드백", "두 번째 답변")
    click("답변 저장")
    # Make a distinct reply to the earlier receipt after the new submission.
    data = contents(old)
    data["feedback"].update(id="late-reply", reply="나중에 추가한 답변")
    manifest = json.dumps(data).encode()
    payload = len(manifest).to_bytes(4, "big") + manifest
    old.write_bytes(hashlib.sha256(payload).digest() + payload)
    read(old)
    click("이전 제출본에 답변 연결")
    expect(button("이전 제출본에 답변 연결")).to_have_count(0)
    assert book()["tasks"][0]["reply"] == "두 번째 답변"
    assert book()["tasks"][0]["replies"][-1]["reply"] == "나중에 추가한 답변"
    read(old)
    click("이전 제출본에 답변 연결")
    expect(button("이전 제출본에 답변 연결")).to_have_count(0)
    assert len(book()["tasks"][0]["replies"]) == 2
    refresh()
    page.locator(".delivery-archive summary").click()
    expect(page.locator(".delivery-archive")).to_contain_text("첫 번째 질문")
    expect(page.locator(".delivery-archive")).to_contain_text("첫 번째 답변")
    expect(page.get_by_role("textbox", name="강사 피드백", exact=True)).to_have_value(
        "두 번째 답변"
    )
    page.locator(".delivery-archive").evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("new-history")
    receipt = book()["tasks"][0]["receipt"]
    fill("학생 질문", "같은 녹음으로 새 질문")
    click("이 기기에 제출")
    now = book()["tasks"][0]
    assert (
        now["receipt"] != receipt
        and len(now["prior"]) == 2
        and now["submission"] == "student-0"
    )
    assert len(now["replies"]) == 3
    for width, height in [
        (320, 640),
        (370, 580),
        (390, 844),
        (844, 390),
        (834, 1112),
        (1280, 720),
        (1380, 910),
    ]:
        page.set_viewport_size({"width": width, "height": height})
        page.locator(".submission-desk").evaluate(
            "e=>e.scrollIntoView({block:'center'})"
        )
        # Let the responsive layout settle even when screenshots are disabled.
        page.wait_for_function(
            """[...document.querySelectorAll("dialog,.sheet,.submission-copy,.submission-desk,.delivery-archive")].every(el=>el.scrollWidth<=el.clientWidth+1)""",
            timeout=2000,
        )
        shot("delivery-" + str(width))
    page.set_viewport_size({"width": 390, "height": 844})
    expand(page, "선택 백업과 복원")
    page.locator("summary").filter(has_text="녹음 선택").click()
    page.get_by_role("checkbox", name="비공개별명0", exact=False).check()
    annotated = contents(save("선택 백업 저장"))
    assert len(annotated["book"]["marks"]) == 1
    assert annotated["entries"][0]["summary"]["notes"][0]["text"] == "비공개레슨노트"
    assert annotated["book"]["comments"][0]["text"] == "비공개텍스트코멘트"
    page.get_by_role(
        "checkbox", name="선택한 녹음의 레슨 노트·목표·강사 평가 포함"
    ).uncheck()
    button("선택 백업 저장").evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("new-backup")
    backup = save("선택 백업 저장")
    for text in [
        "비공개강사메모",
        "비공개레슨노트",
        "비공개평가",
        "비공개텍스트코멘트",
        "숨겨진목표",
        "첫 번째 질문",
        "첫 번째 답변",
        "나중에 추가한 답변",
        "student-1",
        "student-2",
    ]:
        assert text.encode() not in backup.read_bytes(), text
    archive = contents(backup)
    assert len(archive["entries"]) == 1
    assert len(archive["book"]["tasks"][0]["prior"]) == 1
    assert len(archive["book"]["tasks"][0]["replies"]) == 1
    read(backup)
    click("새 수강생으로 복원")
    expect(page.locator(".inline-message")).to_contain_text("복원한 연습")
    restored = page.evaluate(
        "JSON.parse(localStorage.getItem('stvorhy-coach-v1/복원한 연습'))"
    )["tasks"][0]
    assert restored["submission"] != "student-0"
    assert restored["prior"][0]["take"] == restored["submission"]
    assert restored["prior"][0]["receipt"] == restored["replies"][0]["receipt"]
    assert restored["replies"][0]["reply"] == "두 번째 답변"
    page.evaluate(
        """(task)=>{
        const key='stvorhy-coach-v1/내 연습'
        const b=JSON.parse(localStorage.getItem(key))
        b.tasks=[task]
        Object.assign(b.tasks[0],{attempt:'한 번만 확인',repeats:1,due:'2026-12-03'})
        b.tasks.unshift({...b.tasks[0],id:'nextweek',due:'2026-12-10',goal:'다음 주 과제'})
        localStorage.setItem(key,JSON.stringify(b))
    }""",
        task,
    )
    page.reload()
    click("과제·레슨")
    expect(button("과제 열기")).to_have_count(2)
    page.locator(".coach-tabs").get_by_text("오늘", exact=True).click()
    hero = page.locator("dialog .coach-hero")
    expect(hero).to_contain_text("후렴 끝의 모음")
    expect(hero).to_contain_text("2026-12-03")
    expect(hero).to_contain_text("대표본 고르기")
    shot("new-today")
    page.locator(".course-line button").last.click()
    expect(page.locator(".lesson-path")).to_contain_text("후렴 끝의 모음")
    expect(page.locator(".lesson-path")).to_contain_text("대표본 고르기")
    hero.get_by_role("button", name="대표본 고르기").click()
    expect(page.get_by_role("heading", name="후렴 끝의 모음")).to_be_focused()
    shot("task-focus")
    assert not errors, errors
    browser.close()
    print(
        "Passed current vs selected take, private fields, delayed feedback, same recording and previous questions."
    )
