"""Android task lifecycle with a controlled bridge, real WAV decoding and IndexedDB."""
import base64
import math
import os
import random
import shutil
import struct
import tempfile
import wave
from pathlib import Path

from native_separation import native_separation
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
            const audio = args.id === 'b1234567890' && window.bed || window.audio
            return Uint8Array.from(atob(audio), c => c.charCodeAt(0)).buffer
        }
        if (command !== 'android_processing') throw Error(command)
        if (args.action === 'exportFile') {
            const {operation, position, data, size} = args.status
            if (operation === 'begin') window.exportBytes = 0
            if (operation === 'write') {
                if (data.length > 262144 || position !== exportBytes) throw Error('oversized or skipped piece')
                window.exportBytes += atob(data).length
            }
            if (operation === 'seal' && (size !== exportBytes || !size)) throw Error('incomplete file')
            if (operation === 'save') window.saves.push(document.hidden)
            if (operation === 'discard') window.discarded = true
            return null
        }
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
            page.locator("#import-method").select_option("solo")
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
    assert page.evaluate("discarded && exportBytes > 196608")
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
        page.locator("#import-method").select_option("bed")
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


# Use the production processing page. Delay all replies to Studio, including
# progress, until after the service has committed the song or sealed the file.
HOST = """
const invoke = __TAURI_INTERNALS__.invoke
window.saves = []
window.results = []
window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
    const result = await invoke(cmd, args)
    if (cmd !== 'android_processing' || args.action !== 'begin') return result
    const page = document.createElement('iframe')
    page.hidden = true
    page.src = '/processing.html'
    await new Promise(resolve => {page.onload = resolve; document.body.append(page)})
    const studio = new MessageChannel(), host = new page.contentWindow.MessageChannel(), control = new MessageChannel()
    const paused = new Promise(resolve => window.resumeStudio = resolve)
    studio.port2.onmessage = e => {
        const relay = new MessageChannel()
        relay.port1.onmessage = async msg => {
            await paused
            e.ports[0].postMessage(msg.data)
        }
        host.port1.postMessage(e.data, [relay.port2])
    }
    host.port1.onmessage = e => studio.port2.postMessage(e.data)
    window.pieces = []
    window.updates = []
    control.port1.onmessage = ({data}) => {
        const msg = JSON.parse(data)
        if (msg.result) return results.push(msg.result)
        if (msg.stage) return updates.push(msg)
        if (msg.operation === 'write') {
            const piece = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0))
            if (piece.length > 196608 || msg.position > exportBytes) throw Error('invalid write')
            pieces.push([msg.position, piece])
            window.exportBytes = Math.max(exportBytes, msg.position + piece.length)
        } else if (msg.operation === 'seal') {
            if (msg.size !== exportBytes || !msg.name.endsWith('.webm')) throw Error('incomplete WebM')
            window.file = new Uint8Array(msg.size)
            for (const [position, piece] of pieces) file.set(piece, position)
        } else if (msg.operation !== 'prepare' || !window.file) throw Error('unexpected export operation')
        control.port1.postMessage('ok')
    }
    page.contentWindow.dispatchEvent(new MessageEvent('message', {
        data:'stvorhy-work', ports:[host.port2, control.port2]
    }))
    window.dispatchEvent(new MessageEvent('message', {
        data:'stvorhy-' + args.token, ports:[studio.port1]
    }))
    return {enabled:true, workers:true}
}
"""


def verify_service(page, path):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    host = HOST
    if os.environ.get("STVORHY_SERIAL") == "1":
        host = host.replace("'stvorhy-work'", "'stvorhy-work-serial'")
    page.add_init_script("if (window === top) {" + BRIDGE + host + "}")
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    button("곡 불러오기").click()
    page.locator("#import-method").select_option("solo")
    page.locator("dialog input[type=file]").first.set_input_files(path)
    button("불러오기").click()
    page.evaluate("setHidden(true)")
    page.wait_for_function("results.length === 1", timeout=120000)
    assert page.evaluate("results[0] === 'done' && updates.some(s => !s.cancellable)")
    assert page.evaluate("!!localStorage.getItem('stvorhy-pending-song')")
    expect(page.locator("h1 strong")).to_have_text("자유 연습")
    page.evaluate("setHidden(false); resumeStudio()")
    expect(page.locator("h1 strong")).to_have_text(path.stem)
    expect(page.locator(".now .saved")).to_be_visible()
    assert not page.evaluate("localStorage.getItem('stvorhy-pending-song')")

    button("트레이닝").click()
    button("합성 예시 열기").click()
    page.get_by_title("내보내기", exact=True).click()
    choices = page.locator(".take-export input[type=checkbox]")
    choices.first.uncheck()
    choices.last.check()
    page.locator(".take-export button.primary").click()
    page.evaluate("setHidden(true)")
    page.wait_for_function("results.length === 2", timeout=180000)
    assert page.evaluate("results[1] === 'save' && pieces.length > 1 && !saves.length")
    page.evaluate("resumeStudio()")
    expect(page.locator(".loading")).to_contain_text("저장 위치 선택")
    page.evaluate("setHidden(false)")
    expect(page.locator(".loading")).to_have_count(0)
    assert page.evaluate("saves") == [False]
    assert page.evaluate("""async () => {
        const url = URL.createObjectURL(new Blob([file], {type:'video/webm'}))
        const v = document.createElement('video')
        v.muted = true
        v.src = url
        await new Promise((ok, fail) => {v.onloadeddata = ok; v.onerror = fail})
        await new Promise((ok, fail) => {v.onseeked = ok; v.onerror = fail; v.currentTime = v.duration - .3})
        URL.revokeObjectURL(url)
        return isFinite(v.duration) && v.duration > 1 && v.videoWidth === 960 && v.videoHeight === 1080
    }""")
    assert not errors, errors
    print("Service completed song and seekable combined WebM before Studio resumed")


def reference_pair(folder):
    # A reproducible, broadband backing with a known 330 ms delay.
    with wave.open("public/readings/ja_jp.wav", "rb") as f:
        assert (f.getframerate(), f.getnchannels(), f.getsampwidth()) == (16000, 1, 2)
        voice = struct.unpack(f"<{f.getnframes()}h", f.readframes(f.getnframes()))
    rng = random.Random(23)
    backing = [rng.randrange(-4500, 4500) for _ in voice]
    mix = [int(v * 0.8) + b for v, b in zip(voice, backing)]

    def write(name, pcm):
        file = folder / name
        with wave.open(str(file), "wb") as audio:
            audio.setparams((1, 2, 16000, 0, "NONE", "PCM"))
            audio.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))
        return file

    return write("mix.wav", mix), write("original.wav", [0] * 5280 + backing)


def verify_dual_import(page, bed):
    same = os.environ.get("STVORHY_ORIGINAL") == "1"
    models = []
    page.context.on("request", lambda r: models.append(r.url.split("/")[-1]) if "/models/" in r.url else None)
    native_separation(page, models)
    # Observe ownership and worker lifetimes without stubbing inference.
    observe = """
    const decode = OfflineAudioContext.prototype.decodeAudioData
    OfflineAudioContext.prototype.decodeAudioData = function(...args) {
        top.flow.push('decode')
        return decode.apply(this, args)
    }
    window.Worker = class extends Worker {
        constructor(url, options) {
            super(url, options)
            this.kind = url.pathname.split('/').pop().split('.')[0]
        }
        postMessage(data, ...args) {
            super.postMessage(data, ...args)
            if (data.capture) top.flow.push(data.capture.byteLength ? 'copied' : 'transferred')
            if (data.mode === 'fcpe') top.flow.push(data.separated ? 'pitch' : 'separate')
            if (data.mode === 'swift' && !data.separated) top.flow.push('separate')
            if (data.supplied) top.flow.push('reference')
            if (data.refined && data.mode === 'swift' && data.separated && !data.pitch) top.flow.push('swift')
        }
        terminate() {
            super.terminate()
            top.flow.push(this.kind + ' ended')
        }
    }
    """
    host = HOST
    if os.environ.get("STVORHY_SERIAL") == "1":
        host = host.replace("'stvorhy-work'", "'stvorhy-work-serial'")
    page.add_init_script("if (window === top) { window.flow = [];" + BRIDGE + host + "} else {" + observe + "}")
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    pair = reference_pair(bed.parent) if same else (Path("public/readings/ja_jp.wav"), bed)
    page.evaluate("pair => [window.audio, window.bed] = pair", [
        base64.b64encode(f.read_bytes()).decode() for f in pair
    ])
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    button("곡 불러오기").click()
    button("YouTube").click()
    page.get_by_label("곡 YouTube 주소").fill("https://youtu.be/a1234567890")
    page.get_by_label("피치 그래프에 원곡 영상 표시").uncheck()
    page.locator("#import-method").select_option("fcpe")
    quality = page.locator("#import-separator")
    expect(quality).to_be_visible()
    expect(quality).to_be_enabled()
    expect(quality.locator("option")).to_have_text(["Neri Ultra v5", "Stem Fission v1-Small", "Stem Fission v1-Large"])
    note = page.locator("#separator-note")
    expect(note).to_be_hidden()
    before = page.locator(".check").first.bounding_box()["y"]
    page.locator(".separator-info").tap()
    expect(note).to_be_visible()
    expect(note).to_contain_text("비상업적")
    assert before == page.locator(".check").first.bounding_box()["y"]
    page.keyboard.press("Escape")
    expect(note).to_be_hidden()
    page.locator("#import-method").select_option("solo")
    expect(quality).to_have_count(0)
    page.locator("#import-method").select_option("fcpe")
    original = page.get_by_label("원곡과 동일한 반주")
    expect(original).to_have_count(0)
    page.get_by_label("별도 반주 파일 사용").check()
    expect(original).not_to_be_checked()
    method = page.locator("#import-method")
    take = button("내 녹음 분석")
    for choice in ("rmvpe", "mftfa", "split", "solo", "swift", "fcpe"):
        method.select_option(choice)
        expect(page.locator(".import-order")).to_have_text("")
        original.check()
        expect(method).to_be_disabled()
        expect(method).to_have_value("swift")
        expect(method.locator("option:checked")).to_have_text("분리 후 · SwiftF0")
        expect(take).to_be_disabled()
        expect(quality).to_have_count(0)
        expect(page.locator(".import-order")).to_have_text("")
        expect(page.locator("label.check:has-text('원곡과 동일한 반주') + small")).to_have_count(0)
        original.uncheck()
        expect(method).to_be_enabled()
        expect(take).to_be_enabled()
        expect(method).to_have_value(choice)
        expect(method.locator("option[value=swift]")).to_have_text("분리 후 · SwiftF0")
        if choice == "solo":
            expect(quality).to_have_count(0)
        else:
            expect(quality).to_be_visible()
    original.check()
    page.get_by_label("별도 반주 파일 사용").uncheck()
    expect(method).to_be_enabled()
    expect(method).to_have_value("fcpe")
    expect(quality).to_be_visible()
    page.get_by_label("별도 반주 파일 사용").check()
    expect(original).not_to_be_checked()
    button("YouTube").last.click()
    page.get_by_label("반주 YouTube 주소").fill("https://youtu.be/b1234567890")
    if same:
        original.check()
        expect(method.locator("option:checked")).to_have_text("분리 후 · SwiftF0")
    page.get_by_label("가이드에 한글 발음 표시").check()
    if same:
        # Send unrelated audio first. The service must stop before pitch, speech
        # or storage, and leave the same form available for a corrected retry.
        page.evaluate("bad => { window.goodBed = window.bed; window.bed = bad }",
                      base64.b64encode(bed.read_bytes()).decode())
        button("불러오기").click()
        page.wait_for_function("results.length === 1", timeout=30000)
        assert page.evaluate("results[0]") == "error"
        assert page.evaluate("flow") == ["decode", "decode", "reference", "match ended"]
        assert page.evaluate("updates.every(s => s.stage === '반주 타이밍 자동 보정')")
        assert not page.evaluate("localStorage.getItem('stvorhy-pending-song')")
        assert not models, models
        page.evaluate("resumeStudio()")
        expect(page.get_by_text("반주를 정확히 맞출 수 없어 분석을 중단했습니다.", exact=False).first).to_be_visible()
        expect(original).to_be_checked()
        expect(method).to_be_disabled()
        expect(method).to_have_value("swift")
        expect(page.get_by_label("반주 YouTube 주소")).to_have_value("https://youtu.be/b1234567890")
        expect(quality).to_have_count(0)
        page.evaluate("window.bed = goodBed; window.flow = []; window.results = []")
    button("불러오기").click()
    page.wait_for_function("results.length === 1", timeout=300000)
    assert page.evaluate("results[0]") == "done"
    flow = page.evaluate("flow")
    expected = [
        "decode", "decode", "reference", "match ended",
        "swift", "analyze ended", "lyrics ended", "lyrics ended", "decode",
    ] if same else [
        "decode", "separate", "analyze ended", "pitch", "analyze ended",
        "transferred", "match ended", "lyrics ended", "lyrics ended", "decode",
    ]
    assert flow == expected, flow
    stages = page.evaluate("[...new Set(updates.map(s => s.stage))]")
    if same:
        assert stages[:3] == [
            "반주 타이밍 자동 보정", "동일 반주 상쇄로 보컬 분리", "분리한 보컬 피치 검출 · SwiftF0",
        ], stages
        assert "Neri Ultra v5" not in stages, stages
        assert "swift-f0.onnx" in models and "Neri Ultra v5" not in models, models
    else:
        assert "Neri Ultra v5" in stages, stages
        assert "Neri Ultra v5" in models, models
    assert page.evaluate("""async same => {
        const get = req => new Promise(resolve => req.onsuccess = () => resolve(req.result))
        const db = await get(indexedDB.open('stvorhy-library'))
        const songs = await get(db.transaction('songs').objectStore('songs').getAll())
        if (songs.length !== 1) return false
        const [info] = songs
        const a = await get(db.transaction('tracks').objectStore('tracks').get(info.id))
        db.close()
        const correct = same
            ? Math.abs(info.offset + 0.33) < 1/44100 && a.guide.pitch.refined &&
                a.guide.pitch.method === 'swift' && !a.guide.pitch.solo && a.guide.engine.startsWith('SwiftF0')
            : info.offset === 0 && a.backing.size === 3 * 44100 * 4 && a.guide.pitch.method === 'fcpe'
        return correct && info.bedName === 'YouTube · b1234567890' && !info.separated &&
            a.reference.samples * 4 === a.guide.samples.size &&
            a.guide.selected === (same ? 'swift' : 'fcpe') && a.guide.pitch.hz.some(hz => hz > 0) &&
            info.lyrics?.language === 'ja' && info.lyrics.cues.some(c => /[가-힣]/.test(c.text))
    }""", same)
    page.evaluate("resumeStudio()")
    expect(page.locator(".now .saved")).to_be_visible()
    expect(page.locator("h1 strong")).to_have_text("나의 첫 노래 🎵")
    print("Two YouTube inputs, alignment and Japanese cues OK", "SwiftF0" if same else "FCPE")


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

    def new_page():
        return browser.new_page(
            locale="ko-KR",
            user_agent="Android WebView", is_mobile=True, has_touch=True,
            viewport={"width": 360, "height": 780}, service_workers="block",
        )

    verify(new_page(), path)
    verify_service(new_page(), path)
    verify_dual_import(new_page(), path)
    browser.close()
