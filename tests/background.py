"""Android task lifecycle with a controlled bridge, real WAV decoding and IndexedDB."""
import base64
import math
import os
import shutil
import struct
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


BRIDGE = """
window.isTauri = true
window.calls = []
window.callbacks = []
window.__TAURI_INTERNALS__ = {
    transformCallback: f => callbacks.push(f) - 1,
    unregisterCallback: id => delete callbacks[id],
    invoke: async (command, args) => {
        if (command === 'android_microphone') return []
        if (command === 'youtube_audio') {
            // The binary response can arrive before the title on its own channel.
            const title = args.id === 'a1234567890' ? '나의 첫 노래 🎵\\n' : ''
            setTimeout(() => callbacks[args.title.id]({index:0, message:title}), 50)
            return Uint8Array.from(atob(window.audio), c => c.charCodeAt(0)).buffer
        }
        if (command === 'plugin:dialog|save') {
            window.saves.push(document.hidden)
            return null
        }
        if (command !== 'android_processing') throw Error(command)
        if (args.action === 'language') return {system:'ko-KR'}
        calls.push(args)
        if (args.action === 'begin' && window.restricted) throw Error('restricted')
        if (args.action === 'update' && args.status.cancellable === false && window.cancelAtSave) {
            window.cancelAtSave = false
            interrupt(calls.filter(c => c.action === 'begin').length - 1)
        }
        return {enabled: false}
    }
}
window.setHidden = hidden => {
    Object.defineProperty(document, 'hidden', {configurable:true, value:hidden})
    Object.defineProperty(document, 'visibilityState',
        {configurable:true, value:hidden ? 'hidden' : 'visible'})
    document.dispatchEvent(new Event('visibilitychange'))
}
window.interrupt = (index, seq=0) => {
    const {events} = calls.filter(c => c.action === 'begin')[index]
    callbacks[events.id]?.({index:seq, message:{reason:'cancel'}})
}
// Hold the real decode until the test has moved the app into the right state.
const decode = OfflineAudioContext.prototype.decodeAudioData
OfflineAudioContext.prototype.decodeAudioData = async function(...args) {
    await new Promise(resolve => window.proceed = resolve)
    window.proceed = null
    return decode.apply(this, args)
}
"""


def verify(page, path):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(BRIDGE)
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    title = page.locator("h1 strong")
    progress = page.locator(".loading")
    pending = "localStorage.getItem('stvorhy-pending-song')"

    def start(retry=False, audio=path):
        if not retry:
            button("곡 불러오기").click()
            page.locator("dialog select").select_option("solo")
            page.locator("dialog input[type=file]").first.set_input_files(audio)
        button("불러오기").click()
        page.wait_for_function("!!window.proceed")
        expect(progress).to_be_visible()

    def release():
        page.evaluate("proceed()")
        expect(progress).to_have_count(0)

    start()
    expect(progress).to_contain_text("홈으로 나가거나 화면을 꺼도 계속됩니다.")
    button("진행 알림 켜기").click()
    expect(button("진행 알림 켜기")).to_have_count(0)
    page.evaluate("setHidden(true); interrupt(0)")
    release()
    page.evaluate("setHidden(false)")
    expect(title).to_have_text("자유 연습")
    assert not page.evaluate(pending)
    assert page.evaluate("calls.at(-1).status.result") == ""

    # A stale notification must not affect the retry. Save before returning.
    start(retry=True)
    page.evaluate("interrupt(0, 1); setHidden(true); window.cancelAtSave = true")
    release()
    expect(title).to_have_text(path.stem)
    expect(page.locator(".now .saved")).to_be_visible()
    first = page.evaluate(pending)
    assert first
    assert page.evaluate("calls.at(-1).status.result") == "done"
    assert page.evaluate("calls.filter(c => c.action==='finish').length") == 2
    assert not page.evaluate("cancelAtSave")
    assert path.stem not in page.evaluate("JSON.stringify(calls)")

    # Simulate an activity recreated after commit. Do not run a second analysis.
    page.reload()
    expect(title).to_have_text(path.stem)
    page.wait_for_function("!" + pending)
    assert not page.evaluate("calls.length")
    page.reload()
    expect(title).to_have_text("자유 연습")

    # Return to the existing activity instead. A later relaunch must not replay it.
    start()
    page.evaluate("setHidden(true)")
    release()
    assert page.evaluate(pending)
    page.evaluate("setHidden(false); setHidden(false)")
    assert not page.evaluate(pending)
    expect(title).to_have_text(path.stem)
    assert page.evaluate("""async () => {
        const db = await new Promise(resolve => {
            const open = indexedDB.open('stvorhy-library')
            open.onsuccess = () => resolve(open.result)
        })
        const count = db.transaction('songs').objectStore('songs').count()
        return new Promise(resolve => count.onsuccess = () => resolve(count.result))
    }""") == 2

    page.evaluate("""id => {
        localStorage.setItem('stvorhy-pending-song',id)
        localStorage.setItem('studio-v1', JSON.stringify({profile:'별도 연습'}))
    }""", first)
    page.reload()
    page.wait_for_function("!" + pending)
    expect(title).to_have_text("자유 연습")

    button("트레이닝").click()
    button("합성 예시 열기").click()
    # Finish preparing a WAV in the background, then open the Android picker once.
    page.get_by_title("내보내기", exact=True).click()
    page.evaluate("window.saves = []; setHidden(true)")
    page.locator(".take-export button.primary").click()
    page.wait_for_function("calls.some(c => c.action === 'finish' && c.status.result === 'save')")
    expect(progress).to_contain_text("저장 위치 선택")
    assert page.evaluate("saves") == []
    page.evaluate("setHidden(false); setHidden(false)")
    expect(progress).to_have_count(0)
    assert page.evaluate("saves") == [False]
    assert page.evaluate("calls.filter(c => c.action === 'finish').length") == 1

    page.evaluate("window.restricted = true")
    start()
    expect(progress).to_contain_text("작업이 끝날 때까지 앱을 열어 두세요.")
    expect(button("진행 알림 켜기")).to_have_count(0)
    release()
    expect(title).to_have_text(path.stem)
    expect(page.locator(".now .saved")).to_be_visible()
    # A hidden decode error keeps the existing song and offers a retry.
    page.evaluate("window.restricted = false")
    broken = path.with_name("broken.wav")
    broken.write_bytes(b"invalid WAV")
    start(audio=broken)
    page.evaluate("setHidden(true)")
    release()
    assert page.evaluate("calls.at(-1).status.result") == "error"
    assert not page.evaluate(pending)
    page.evaluate("setHidden(false)")
    expect(title).to_have_text(path.stem)
    expect(page.locator("dialog")).to_contain_text("오디오를 해석할 수 없습니다")
    expect(button("불러오기")).to_be_enabled()
    page.reload()
    page.evaluate("data => window.audio = data", base64.b64encode(path.read_bytes()).decode())
    for video, expected in [("a1234567890", "나의 첫 노래 🎵"), ("b1234567890", "YouTube · b1234567890")]:
        button("곡 불러오기").click()
        button("YouTube").click()
        page.get_by_label("곡 YouTube 주소").fill("https://youtu.be/" + video)
        page.locator("dialog select").select_option("bed")
        button("불러오기").click()
        page.wait_for_function("!!window.proceed")
        release()
        expect(title).to_have_text(expected)
        button("곡 보관함").click()
        expect(page.locator(".saved-song strong").first).to_have_text(expected)
        page.get_by_title("닫기", exact=True).click()
        assert expected not in page.evaluate("JSON.stringify(calls)")
    assert not errors, errors
    print("background import, cancel/retry, restore once, profile, save picker, decode error and YouTube titles OK")


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    path = Path(tmp) / "test-background.wav"
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        audio.writeframes(b"".join(
            struct.pack("<h", int(8400 * math.sin(i * 2 * math.pi * 330 / 44100)))
            for i in range(44100)
        ) * 3)
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
    )
    expect.set_options(timeout=30000)
    verify(browser.new_page(
        locale="ko-KR",
        user_agent="Android WebView", is_mobile=True, has_touch=True,
        viewport={"width": 360, "height": 780}, service_workers="block",
    ), path)
    browser.close()
