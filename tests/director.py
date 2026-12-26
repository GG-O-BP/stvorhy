"""Exercise timing, metadata, suggested repertoire and Praat TextGrid in the built studio."""

import os
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    shots = Path(os.getenv("STVORHY_SHOTS", td))
    p = b.new_page(locale="ko-KR", viewport={"width": 390, "height": 844}, service_workers="block")
    p.set_default_timeout(10000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.get_by_label(n, exact=True)

    def summary(n):
        p.locator("summary").filter(has_text=n).click()

    btn("트레이닝").click()
    btn("합성 예시 열기").click()
    btn("연습 도구").click()
    btn("구간·반복").click()
    btn("반주 지휘").click()
    expect(p.locator(".director")).to_be_visible()
    pos = field("재생 위치")
    field("지휘 속도").focus()
    p.keyboard.press("Home")
    field("지휘 가이드").focus()
    p.keyboard.press("End")
    btn("늘임표").click()
    p.wait_for_timeout(350)
    t = float(pos.input_value())
    p.wait_for_timeout(430)
    assert abs(float(pos.input_value()) - t) < 0.01
    p.screenshot(path=shots / "director.png")
    btn("이어가기").click()
    p.wait_for_timeout(690)
    delta = float(pos.input_value()) - t
    print("Conductor, 550ms at .55x", delta, flush=True)
    assert 0.1 < delta < 0.65
    p.locator(".director").get_by_role("button", name="중지", exact=True).click()
    btn("구간·반복").click()
    p.get_by_text("방금 지휘 저장").click()
    btn("지휘 재현").click()
    expect(p.locator(".director")).to_contain_text("저장한 지휘")
    expect(p.locator(".director")).to_contain_text("55%")
    p.locator(".director").get_by_role("button", name="중지", exact=True).click()
    if os.getenv("STVORHY_TRAINING_ONLY") != "1":
        p.evaluate("""()=>{
     window.inputs=[];
     const ctx=new AudioContext();
     const out=ctx.createMediaStreamDestination(),merge=ctx.createChannelMerger(2);
     merge.connect(out);
     [220,329.62756].forEach((hz,i)=>{const o=ctx.createOscillator();o.frequency.value=hz;o.connect(merge,0,i);o.start()})
     navigator.mediaDevices.getUserMedia=async function(){
      const tracks=out.stream.clone();const t=tracks.getAudioTracks()[0];t.getSettings=()=>({channelCount:2});inputs.push(t);return tracks
     }
     }""")
    btn("음형·청음").click()
    if os.getenv("STVORHY_TRAINING_ONLY") != "1":
        expand(p, "두 사람의 실시간 화음")
        btn("저장 없이 두 성부 듣기").click()
        p.wait_for_function(
            "document.querySelector('.duo-values')?.innerText.includes('329.')"
        )
        values = p.locator(".duo-values").inner_text()
        assert "220." in values or "219." in values, values
        print(values, flush=True)
        p.wait_for_function(
            """Array.from(document.querySelectorAll('.lanes path')).filter(el=>(el.getAttribute('d').match(/L/g)||[]).length>=25).length===2"""
        )
        p.screenshot(path=shots / "duo.png")
        btn("화음 측정 중지").click()
        assert p.evaluate("inputs.every(t=>t.readyState==='ended')")
    expand(p, "변박과 세분박")
    field("박 묶음").fill("3+2 3+2+2")
    field("4분음표 BPM").fill("185")
    p.keyboard.press("Tab")
    field("전체 마디 수").fill("6")
    p.keyboard.press("Tab")
    btn("박자만 듣기").click()
    p.wait_for_function("document.querySelector('.bar-count')?.dataset.bar==='1'")
    tap = p.locator(".beat-taps button")
    y = tap.bounding_box()["y"]
    btn("일시 정지").click()
    pos.fill(str(float(pos.get_attribute("max")) - 0.3))
    expect(p.locator(".bar-count")).to_have_attribute("data-bar", "5")
    assert abs(tap.bounding_box()["y"] - y) < 0.5
    p.screenshot(path=shots / "pulse.png")
    assert not errors, errors
    b.close()
