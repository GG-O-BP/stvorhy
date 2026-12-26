"""Test optional non-commercial model import, mixed-recording safeguards and exports on a release build."""

import array
import os
import shutil
import sys
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")


def vocal(name):
    with wave.open("public/vocalset/" + name + ".wav") as f:
        assert (
            f.getsampwidth() == 2
            and f.getframerate() == 44100
            and f.getnchannels() == 1
        )
        f.setpos(44100)
        return array.array("h", f.readframes(3 * 44100))


with sync_playwright() as pw, tempfile.TemporaryDirectory() as d:
    path = Path(d) / "mixed.wav"
    a, b = vocal("f1_scales_straight_a"), vocal("m5_arpeggios_straight_u")
    with wave.open(str(path), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", ""))
        f.writeframes(array.array("h", ((x + y) // 2 for x, y in zip(a, b))).tobytes())
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    p = browser.new_page(
        locale="ko-KR",
        service_workers="block", viewport={"width": 1380, "height": 910}
    )
    p.set_default_timeout(12000)
    errors = []
    p.on(
        "request",
        lambda r: (
            errors.append(r.url)
            if r.url.startswith("http") and not r.url.startswith(url)
            else None
        ),
    )
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)

    def btn(label):
        return p.get_by_role("button", name=label, exact=True)

    def click(label):
        btn(label).click()

    click("곡 불러오기")
    p.locator("input[type=file]").first.set_input_files(path)
    p.locator("#import-method").select_option("student")
    click("불러오기")
    expect(p.locator(".overlay")).to_have_count(0, timeout=45000)
    click("테이크 복습")
    p.get_by_text("M0TET와 VESPA · 기기 내 선택 모델", exact=True).click()
    p.locator('input[accept=".zip"]').set_input_files(Path(sys.argv[1]).resolve())
    click("선택 구간 성부 분리")
    expect(btn("분리음 듣기")).to_have_count(2, timeout=120000)
    expect(p.locator("dialog")).to_contain_text("개인 평가는 보류")
    btn("분리음 듣기").first.evaluate('el=>el.scrollIntoView({block:"center"})')
    if os.getenv("STVORHY_SHOTS"):
        p.screenshot(path=Path(os.environ["STVORHY_SHOTS"]) / "voices.png")
    data = p.evaluate("""async()=>{
      const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)})
      const req=db.transaction('index').objectStore('index').getAll()
      return await new Promise(ok=>req.onsuccess=()=>ok(req.result))
    }""")
    assert (
        len(data) == 1 and data[0]["conditions"]["mixed"] and data[0]["match"] is None
    )
    for label in ["WAV", "F0"]:
        with p.expect_download() as dl:
            btn(label).first.click()
        assert dl.value.path().stat().st_size > 3000
    click("저장한 모델 제거")
    expect(btn("선택 구간 성부 분리")).to_be_hidden()
    assert not errors, errors
    print(
        "Student file separation, analysis persistence, score suppression, WAV/F0 and model removal OK"
    )
    browser.close()
