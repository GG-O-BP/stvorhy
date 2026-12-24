"""Change direction mid-exercise. Each call has a new teacher cue and an individual take."""

import json
import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        permissions=["microphone"],
        viewport={"width": 320, "height": 640},
        service_workers="block",
    )
    p.set_default_timeout(8000)
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(label):
        return p.get_by_role("button", name=label, exact=True)

    def click(label):
        btn(label).click()

    def fill(name, n):
        p.locator("dialog").get_by_label(name, exact=True).fill(str(n))
        p.keyboard.press("Tab")

    p.locator(".studio").wait_for()
    if not btn("음형·청음").is_visible() and p.locator(".tools-toggle").is_visible():
        p.locator(".tools-toggle").click()
    click("음형·청음")
    click("이 화면의 도구 찾기")
    p.locator(".coach-index").get_by_text("건반으로 음형 만들기").click()
    fill("음형", "0 2")
    fill("반복 횟수", "2")
    fill("조 이동 사이 휴식 (초)", "0")
    click("한 조씩 시범과 응답 녹음")
    click("하행으로")
    expect(btn("상행으로")).to_be_visible()
    expect(btn("중지")).to_be_in_viewport()
    if os.getenv("STVORHY_SHOTS"):
        p.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "pattern.png")
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=26000)
    data = p.evaluate("""async()=>{
      const db=await new Promise(ok=>{let r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)})
      const req=db.transaction('index').objectStore('index').getAll()
      return await new Promise(ok=>req.onsuccess=()=>ok(req.result.sort((a,b)=>a.created-b.created)))
    }""")
    assert [json.loads(t["source"].removeprefix("pattern-"))["root"] for t in data] == [
        60,
        59,
    ]
    assert all(t["conditions"]["support"] == "시범 뒤" for t in data)
    b.close()
    print("Descending on demand, two individual recordings and mobile stop button OK")
