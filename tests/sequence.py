"""Apply a two-note rehearsal to the original and retain each individual attempt."""

import os
import shutil
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        permissions=["microphone"],
        viewport={"width": 390, "height": 844},
        service_workers="block",
    )
    p.set_default_timeout(7000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)

    def btn(label):
        return p.get_by_role("button", name=label, exact=True)

    def click(label):
        btn(label).click()

    def field(name, n):
        p.locator("dialog").get_by_label(name, exact=True).fill(str(n))
        p.keyboard.press("Tab")

    def review():
        expect(btn("같은 단계 다시")).to_be_visible(timeout=18000)

    click("트레이닝")
    click("합성 예시 열기")
    click("구간·반복")
    field("시작", 0.22)
    field("끝", 1.58)
    click("이 구간 연습")
    click("구간·반복")
    expand(p, "리프와 도약 나눠 부르기")
    click("첫 묶음부터 따라 부르기")
    expect(p.locator(".run-status")).to_contain_text("시범 듣기")
    review()
    if os.getenv("STVORHY_SHOTS"):
        p.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "sequence.png")
    click("같은 단계 다시")
    expect(p.locator(".run-status")).to_be_visible()
    review()
    for label in [
        "원래 가사로 연결",
        "앞뒤까지 이어 부르기",
        "가이드 없이 확인",
        "연습 완료",
    ]:
        action = btn("통과 · " + label)
        expect(action).to_be_visible(timeout=16000)
        action.click()
    expect(btn("같은 단계 다시")).to_be_hidden()
    result = p.evaluate("""async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)})
      const req=db.transaction('index').objectStore('index').getAll()
      return await new Promise(ok=>req.onsuccess=()=>ok(req.result.sort((a,b)=>a.created-b.created)))
    }""")
    assert len(result) == 5, len(result)
    assert [r["link"]["passed"] for r in result] == [False, True, True, True, True]
    assert len({r["link"]["id"] for r in result}) == 1
    assert result[0]["source"] != result[-1]["source"] == result[0]["link"]["source"]
    assert (
        result[-1]["conditions"]["guide"] == 0
        and result[-1]["conditions"]["tempo"] == 1
    )
    assert result[-2]["conditions"]["guide"] > 0
    assert result[2]["conditions"]["range"][0] == 0.22
    click("곡 연습")
    expand(p, "가사·발음과 프레이징")
    field("발음", "아")
    field("숨과 연결 A", "연결")
    field("숨과 연결 B", "숨")
    click("음절 저장")
    click("구간·반복")
    click("숨 계획 A와 B 연속 녹음")
    expect(p.locator(".run-status")).to_contain_text("숨 A")
    expect(p.locator(".run-status")).to_contain_text("숨 B", timeout=16000)
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=16000)
    plans = p.evaluate("""async()=>{
      const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)})
      const req=db.transaction('index').objectStore('index').getAll()
      return await new Promise(ok=>req.onsuccess=()=>ok(req.result.sort((a,b)=>a.created-b.created).slice(-2).map(r=>r.conditions.plan)))
    }""")
    assert plans == ["A", "B"], plans
    assert not errors, errors
    print(
        "Two-note practice, retry, transfer, context, final unassisted take grouped history and breath plans OK"
    )
    b.close()
