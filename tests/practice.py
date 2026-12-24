"""Practice UI regression with a fresh profile, synthetic guide and virtual G4 input."""

from pathlib import Path
import math
import os
import re
import shutil
import struct
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")


def shot(name):
    if shots:
        page.screenshot(path=Path(shots) / f"{name}.png")


def button(name):
    return page.get_by_role("button", name=name, exact=True)


def title(name):
    return page.get_by_title(name, exact=True)


def reachable(locator):
    expect(locator).to_be_enabled()
    assert locator.evaluate("""el => {
        const r = el.getBoundingClientRect()
        return r.width>=24 && r.height>=24 && r.top>=0 && r.bottom<=innerHeight &&
          r.left>=0 && r.right<=innerWidth && el.contains(document.elementFromPoint(
            r.left+r.width/2, r.top+r.height/2))
    }"""), locator


with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    source = Path(folder) / "g4.wav"
    with wave.open(str(source), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        signal = (int(7600 * math.sin(math.tau * 392 * i / 44100)) for i in range(44100))
        f.writeframes(struct.pack("<44100h", *signal) * 10)
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio",
              f"--use-file-for-fake-audio-capture={source}"],
    )
    page = browser.new_page(locale="ko-KR", viewport={"width": 370, "height": 580}, device_scale_factor=2,
                            has_touch=True, is_mobile=True, permissions=["microphone"])
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    expect(page.locator(".brand")).to_have_text("스토보리")
    expect(page.locator(".now strong")).to_have_text("자유 연습")
    expect(page.locator(".note")).to_have_text("—")
    for control in ("재생", "5초 뒤로", "5초 앞으로", "구간 반복", "내보내기"):
        expect(title(control)).to_be_disabled()
    expect(title("녹음 시작")).to_be_enabled()
    expect(title("마이크 모니터링")).to_be_enabled()
    title("환경 설정").click()
    page.locator(".legal summary").click()
    for notice in ("SPDX-License-Identifier: MPL-2.0", "open source and model acknowledgments",
                   "Mozilla Public License Version 2.0", "GNU GENERAL PUBLIC LICENSE"):
        expect(page.locator(".legal pre")).to_contain_text(notice)
    page.keyboard.press("Escape")
    button("트레이닝").click()
    button("합성 예시 열기").click()
    expect(page.locator(".now")).to_contain_text("합성 가이드와 보컬")
    expect(title("재생")).to_be_enabled()
    page.reload()
    expect(page.locator(".now strong")).to_have_text("자유 연습")
    expect(title("내보내기")).to_be_disabled()
    button("트레이닝").focus()
    page.keyboard.press("Space")
    page.keyboard.press("Tab")
    assert page.evaluate("!!document.activeElement.closest('dialog')")
    page.keyboard.press("Escape")
    expect(button("트레이닝")).to_be_focused()
    for _ in range(3):
        button("트레이닝").press("Enter")
        page.keyboard.press("Escape")
        expect(button("트레이닝")).to_be_focused()
    title("꽉 찬 화면").click()
    page.keyboard.press("Escape")
    expect(button("트레이닝")).to_be_visible()
    button("곡 보관함").click()
    button("새 곡 불러오기").click()
    title("뒤로").click()
    expect(button("새 곡 불러오기")).to_be_visible()
    page.keyboard.press("Escape")
    button("트레이닝").click()
    button("롱톤").click()
    button("연습 시작").click()
    title("일시 정지").click()
    page.locator(".timeline input").fill("1")
    button("이 음 반복").tap()
    expect(page.locator(".loopbar")).to_contain_text("00:00.24")
    reachable(title("녹음 시작"))
    title("녹음 시작").tap()
    expect(page.locator(".note")).to_have_text("G4")
    expect(page.locator(".cent")).to_have_text(re.compile(r"(69[5-9]|70[0-5]) ct 높음"))
    expect(page.locator(".pitch-info")).to_contain_text("목표 C4")
    reachable(title("녹음 중지"))
    shot("g4-c4")
    # The selected 3.48 s note ends on its own even if screenshot capture
    # blocks the test process. Check the rewind, then use the full exercise
    # for a manual stop after switching views. Keep the default tempo.
    expect(page.locator(".toast")).to_contain_text("레슨 기록에 저장",timeout=14000)
    reachable(title("녹음 시작"))
    expect(page.locator(".timeline input")).to_have_value("0.24")
    title("반복 해제").tap()
    expect(title("구간 반복")).to_be_visible()
    title("녹음 시작").tap()
    expect(page.locator(".note")).to_have_text("G4")
    reachable(title("녹음 중지"))
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).tap()
    reachable(title("녹음 중지"))
    page.get_by_role("tab", name="피치-볼륨", exact=True).tap()
    reachable(title("녹음 중지"))
    title("녹음 중지").tap()
    expect(page.locator(".toast")).to_contain_text("레슨 기록에 저장")
    reachable(title("녹음 시작"))
    button("곡 보관함").click()
    button("현재 곡 저장").click()
    expect(button("열기")).to_be_visible()
    # Seed only this new context's generated exercise with test cues.
    page.evaluate("""async () => new Promise((resolve,reject)=>{
        const open=indexedDB.open('stvorhy-library')
        open.onsuccess=()=>{
          const db=open.result,tx=db.transaction('songs','readwrite')
          const songs=tx.objectStore('songs'),read=songs.getAll()
          read.onsuccess=()=>{
            const [info]=read.result
            info.name='합성 롱톤 · 발음과 가이드 표시 확인을 위한 긴 제목'
            info.lyrics={language:'ko',cues:['아','이','우','에','아에이오우아이우에오','오'].map(
              (text,i)=>({t:0.5+i*0.85,text}))}
            songs.put(info)
          }
          tx.onabort=()=>reject(tx.error)
          tx.oncomplete=()=>{db.close();resolve()}
        }
    })""")
    button("열기").click()
    button("이").tap()
    expect(page.locator(".timeline input")).to_have_value("1.35")
    expect(button("이")).to_have_attribute("aria-current", "true")
    button("이 음절 반복").tap()
    expect(page.locator(".loopbar")).to_contain_text("00:01.35 – 00:02.20")
    reachable(title("녹음 시작"))
    title("녹음 시작").tap()
    expect(page.locator(".toast")).to_contain_text("레슨 기록에 저장")
    expect(title("녹음 시작")).to_be_visible()
    expect(page.locator(".timeline input")).to_have_value("1.35")
    expect(button("이")).to_have_attribute("aria-current", "true")
    shot("syllable-saved")
    title("반복 해제").tap()
    page.locator(".timeline input").fill("3.9")
    for width, height in [(320, 640), (844, 390), (390, 844), (1380, 910)]:
        page.set_viewport_size(dict(width=width,height=height))
        page.wait_for_timeout(120)
        reachable(title("녹음 시작"))
        reachable(title("구간 반복"))
        reachable(button("오"))
        expect(button("아에이오우아이우에오")).to_have_attribute("aria-current", "true")
        assert page.evaluate("""()=>{
            const main=document.querySelector('main')
            const cue=document.querySelector('.phrase [aria-current]')
            return main.scrollWidth<=main.clientWidth && !!cue.closest('.plot') &&
                cue.getBoundingClientRect().bottom <= document.querySelector('.plot').getBoundingClientRect().bottom
        }""")
        shot(f"long-{width}")
    page.set_viewport_size(dict(width=390,height=844))
    page.locator(".timeline input").fill("2.2")
    button("이 음절 반복").tap()
    page.locator("main").focus()
    page.keyboard.press("Space")
    expect(title("일시 정지")).to_be_visible()
    page.keyboard.press("Space")
    expect(title("재생")).to_be_visible()
    button("발음 편집").click()
    page.get_by_label("3번 발음",exact=True).fill("음절")
    button("발음 적용").click()
    expect(button("음절")).to_be_visible()
    assert not errors, errors
    print("Focus, rapid menu reversal, G4 vs C4, mode switching, cue seeking, retry and long labels OK")
    browser.close()
