"""Check grouped repetitions, delayed input, register changes and set-list cut points."""

import json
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
    # Delay worklet delivery to force output to finish before the last
    # packets arrive. Captured audio still ends at the selected boundary.
    p.add_init_script("""(()=>{
        const Node=window.AudioWorkletNode
        window.AudioWorkletNode=class extends Node{
            constructor(...args){
                super(...args)
                if(args[1]!=='vocal-input')return
                const port=this.port
                let fn
                Object.defineProperty(port,'onmessage',{get:()=>fn,set:f=>{fn=f}})
                port.addEventListener('message',e=>setTimeout(()=>fn?.(e),68))
                port.start()
                window.delayedInput=true
            }
        }
    })()""")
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

    shots = os.getenv("STVORHY_SHOTS")

    def shot(n):
        if shots:
            p.wait_for_timeout(150)
            p.screenshot(path=Path(shots) / (n + ".png"))

    click("트레이닝")
    click("합성 예시 열기")
    p.get_by_title("트랙 믹서", exact=True).click()
    click("가이드 보컬 켜기")
    click("완료")
    click("구간·반복")
    field("시작", 0.22)
    field("끝", 1.72)
    click("이 구간 연습")
    click("구간·반복")
    field("녹음 횟수", 5)
    field("회당 키 변화 (반음)", 4)
    field("마지막 회 속도 (%)", 120)
    expect(btn("연속 녹음 시작")).to_be_disabled()
    expect(btn("시범 → 내 차례")).to_be_disabled()
    plan = p.locator(".round-plan")
    plan.evaluate("e=>e.scrollIntoView({block:'center'})")
    shot("limit")
    click("4회까지만 부르기")
    expect(plan.locator("tbody tr")).to_have_count(4)
    field("회당 키 변화 (반음)", 1)
    field("한 단계에 부를 횟수", 2)
    field("마지막 회 속도 (%)", 110)
    field("사이 휴식 (초)", 3)
    field("준비 박", 0)
    p.locator("dialog").get_by_label(
        "연속 녹음에서 가이드를 마지막 회까지 줄이기"
    ).check()
    expect(plan.locator("tbody tr").last).to_contain_text("끔")
    for w, h in [
        (320, 640),
        (370, 580),
        (390, 844),
        (844, 390),
        (834, 1112),
        (1280, 720),
        (1380, 910),
    ]:
        p.set_viewport_size({"width": w, "height": h})
        plan.evaluate("e=>e.scrollIntoView({block:'center'})")
        shot("plan-" + str(w))
        assert plan.evaluate("e=>e.clientWidth>=e.scrollWidth-1")
    p.set_viewport_size({"width": 390, "height": 844})
    click("연속 녹음 시작")
    status = p.locator(".run-status")
    for i in range(1, 4):
        expect(status).to_contain_text("휴식", timeout=20000)
        expect(status).to_contain_text(f"{i} / 4")
        if i == 1:
            shot("rest")
        click("건너뛰기")
        expect(status).to_contain_text(str(i + 1) + " / 4", timeout=20000)
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=15000)
    data = p.evaluate("""async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)})
      const req=db.transaction('index').objectStore('index').getAll()
      return await new Promise(ok=>req.onsuccess=()=>ok(req.result.sort((a,b)=>a.created-b.created).map(x=>x.conditions)))
    }""")
    print(json.dumps([[x["tempo"], x["key"], x["guide"], x["range"]] for x in data]))
    assert [x["tempo"] for x in data] == [1, 1, 1.1, 1.1]
    assert [x["key"] for x in data] == [0, 0, 1, 1]
    assert data[0]["guide"] > 0
    assert all(
        abs(x["guide"] - data[0]["guide"] * (1 - i / 3)) < 0.0001
        for i, x in enumerate(data)
    )
    assert all(
        abs(x["range"][0] * x["tempo"] - 0.22) < 0.02
        and abs(x["range"][1] * x["tempo"] - 1.72) < 0.03
        for x in data
    )
    click("레슨과 과제 제출")
    expand(p, "포트폴리오와 세트리스트")
    click("16마디")
    expect(p.locator("dialog")).to_contain_text("16마디보다 곡이 짧아")
    field("마디 수 직접 지정", 2)
    click("세트에 추가")
    click("완곡")
    click("세트에 추가")
    items = p.evaluate(
        "JSON.parse(localStorage.getItem('stvorhy-coach-v1/내 연습')).sets"
    )
    assert items[0]["range"][1] < items[1]["range"][1] and items[1]["range"][0] == 0
    p.get_by_role("button", name="무대 보기", exact=True).first.click()
    expect(p.get_by_role("region", name="공연 세트")).to_contain_text("1 / 2")
    p.get_by_role("button", name="다음 곡").click()
    expect(p.get_by_role("region", name="공연 세트")).to_contain_text("2 / 2")
    click("세트 종료")
    assert p.evaluate("window.delayedInput")
    assert not errors, errors
    b.close()
