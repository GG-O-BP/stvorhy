"""Local synthetic recording, offscreen rendering and decoded download checks."""

import math
import os
import shutil
import struct
import tempfile
import wave
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from views import HARMONICS, MOVIES, TABLE


def tone(path, hz, amplitude):
    with wave.open(str(path), "wb") as file:
        file.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        second = b"".join(
            struct.pack("<h", round(amplitude * 32767 * math.sin(2 * math.pi * i * hz / 44100)))
            for i in range(44100)
        )
        file.writeframes(second * 10)


def read_output(page, path):
    # A fresh file input and media elements in a blank test page, outside the app.
    page.locator("input").set_input_files(path)
    return page.locator("input").evaluate("""async input => {
        const file = input.files[0]
        const context = new AudioContext({sampleRate: 44100})
        const buffer = await context.decodeAudioData(await file.arrayBuffer())
        await context.close()
        const samples = buffer.getChannelData(0).slice(22050, 66150)
        const levels = [440, 330, 107].map(hz => {
            // A fake microphone can restart its phase under load. Measure
            // short, windowed magnitudes instead of assuming phase continuity.
            let amplitude = 0
            for(let offset=0; offset<samples.length; offset+=4410) {
                let x=0, y=0
                for(let i=0; i<4410; i++) {
                    const phase = 2*Math.PI*i*hz/44100
                    const sample = samples[offset+i]*(1-Math.cos(2*Math.PI*i/4410))
                    x += sample*Math.cos(phase)
                    y += sample*Math.sin(phase)
                }
                amplitude += Math.hypot(x,y)
            }
            return 2*amplitude/samples.length
        })
        const result = {duration:buffer.duration, levels}
        if (file.name.endsWith('.wav')) return result
        const v = document.createElement('video')
        v.muted = true
        v.src = URL.createObjectURL(file)
        await new Promise((res, rej) => {v.onloadeddata = res; v.onerror = rej})
        await new Promise((res, rej) => {v.onseeked = res; v.onerror = rej; v.currentTime = 1.4})
        const c = document.createElement('canvas')
        c.width = v.videoWidth
        c.height = v.videoHeight
        const ctx = c.getContext('2d')
        ctx.drawImage(v, 0, 0)
        URL.revokeObjectURL(v.src)
        function colors(top, h, left=70) {
            const pixels = ctx.getImageData(left, top, 120, h).data
            let green=0, guide=0, light=0
            const guideColumns = new Set()
            for (let j=0; j<pixels.length; j+=4) {
                const [r,g,b] = pixels.subarray(j,j+3)
                if (g>160 && g-b>35 && g>r) green++
                // guideColor is off-white. Lavender identifies a prior take.
                // Check width too so a single playhead cannot count as a trace.
                if (Math.min(r,g,b)>155 && Math.max(r,g,b)-Math.min(r,g,b)<25) {
                    guide++
                    guideColumns.add(j/4%120)
                }
                if (r+g+b>390) light++
            }
            return {green,guide,light,guideWidth:guideColumns.size}
        }
        const both=c.height===1080
        const stacked=both && file.name.includes('수치표')
        const full=file.name.includes('배음 레벨')
        return {...result, height:c.height, width:c.width, videoTime:v.duration,
            table:full?(both?colors(740,318,235):colors(185,348,627)):
                both?colors(835,230,815):colors(75,455,835),
            harmonics:full?(both?colors(910,164,830):colors(193,339,830)):null,
            pitch:colors(10,stacked?(full?290:330):370),
            guideSpectrum:stacked?full?colors(310,117):colors(350,135):colors(both?480:5,170),
            guideWave:colors(stacked?(full?436:497):both?688:190,60),
            voiceSpectrum:stacked?full?colors(494,117):colors(560,135):colors(both?777:265,170),
            voiceWave:colors(stacked?(full?619:707):both?980:448,60)}
    }""")


def level(page, name, value):
    page.get_by_role("slider", name=name + " 음량").evaluate("""(e,value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e,value)
        e.dispatchEvent(new Event('input',{bubbles:true}))
    }""", value)


def run(browser, folder):
    page = browser.new_page(locale="ko-KR", viewport={"width": 1280, "height": 800}, service_workers="block")
    if os.getenv("STVORHY_MOBILE") == "1":
        page.add_init_script("Object.defineProperty(navigator, 'deviceMemory', {value: 2})")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: print(m.type, m.text[:200], flush=True) if "재시도" in m.text or m.type == "warning" else None)
    page.add_init_script("""window.encoded = {pitch:0,spectrum:0,combined:0}
        window.combinedRuns = []
        window.tables = {spectrum:[],combined:[]}
        window.full = {spectrum:[],combined:[]}
        window.partials = {spectrum:[],combined:[]}
        window.measured = 0
        window.Worker = class extends Worker {
            postMessage(data,...args) {
                const table=data?.sources?.table
                if (data?.parts && data.n && data.revision === undefined) window.measured++
                if (table) {
                    const layout=data.layouts[0]
                    const target=table.partials ? window.full : window.tables
                    target[layout].push(...table.readings)
                    if (table.partials) window.partials[layout].push(...table.partials.map(frame=>
                        Object.fromEntries(Object.entries(frame).map(([key,f])=>[key,f && {
                            levels:f.levels, peak:f.curve.indexOf(Math.max(...f.curve))/(f.curve.length-1)
                        }]))))
                }
                super.postMessage(data,...args)
            }
            constructor(...args) {
                super(...args)
                // A cancelled encoder can have completed one or more blocks.
                // Count each worker separately, including the retry from zero.
                const stamps = []
                this.addEventListener('message', ({data}) => {
                    if (data.error) console.warn(data.error)
                    if (data.layout && data.frames) window.encoded[data.layout] += data.frames.length
                    if (data.layout === 'combined' && data.frames?.length) {
                        if (!stamps.length) window.combinedRuns.push(stamps)
                        stamps.push(...data.frames.map(frame=>frame.timestamp))
                    }
                })
            }
        }
    """)
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    title = lambda name: page.get_by_title(name, exact=True)
    choices = page.locator(".take-export input[type=checkbox]")
    action = page.locator(".take-export button.primary")

    def download(as_name=None):
        with page.expect_download(timeout=30000) as info:
            action.click()
        path = folder / (as_name or info.value.suggested_filename)
        info.value.save_as(path)
        return path

    button("곡 불러오기").click()
    page.locator("input[type=file]").first.set_input_files(folder / "guide.wav")
    page.locator("#import-method").select_option("solo")
    page.get_by_text("별도 반주 파일 사용").click()
    page.locator("input[type=file]").last.set_input_files(folder / "piano.wav")
    button("불러오기").click()
    expect(page.locator(".now strong")).to_have_text("guide", timeout=120000)
    title("트랙 믹서").click()
    level(page, "가이드 보컬", 0.7)
    button("완료").click()
    title("녹음 시작").click()
    expect(page.locator(".note")).to_have_text("A4", timeout=12000)
    page.wait_for_timeout(1900)
    expect(page.locator(".plot canvas")).to_be_visible()
    expect(page.locator(".sonogram,video")).to_have_count(0)
    deferred = page.evaluate("""() => /Android|Mobile|iPhone|iPad/i.test(navigator.userAgent) ||
                                navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4""")
    if deferred:
        assert page.evaluate("!encoded.pitch && !encoded.spectrum")
    else:
        page.wait_for_function("encoded.pitch > 0 && encoded.spectrum > 0", timeout=5000)
    expect(title("녹음 중지")).to_be_visible()
    print("Recording", page.evaluate("encoded"), flush=True)
    assert page.evaluate("!encoded.combined")
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    expect(page.locator(".sonogram .spectrogram").last).to_be_visible()
    expect(page.locator(".plot,video")).to_have_count(0)
    title("녹음 중지").click()
    page.get_by_role("tab", name="피치-볼륨", exact=True).click()
    title("트랙 믹서").click()
    expect(page.get_by_role("slider", name="가이드 보컬 음량")).to_have_value("0.7")
    level(page, "내 보컬", 0.5)
    level(page, "가이드 보컬", 0.4)
    level(page, "반주", 0.3)
    button("완료").click()
    title("내보내기").click()
    expect(choices).to_have_count(8)
    assert choices.evaluate_all("boxes=>boxes.map(b=>b.ariaLabel)") == ["오디오"] + [m + " 영상" for m in MOVIES]
    expect(page.locator(".take-export > [role=group]")).to_have_text("")
    expect(page.locator(".take-export .lucide-table-properties")).to_have_count(4)
    expect(page.locator(".take-export .lucide-chart-no-axes-column")).to_have_count(2)
    choices.first.uncheck()
    expect(action).to_be_disabled()
    for box in choices.all():
        box.check()
    expect(action).to_have_accessible_name("8개 다운로드 · ZIP")
    expect(action).to_have_text("8 · ZIP")
    expect(page.locator(".take-export summary")).to_contain_text("내 보컬 50% · 가이드 40% · 반주 30%")
    archive = download()
    print("Batch", archive.name, page.evaluate("encoded"), flush=True)
    with zipfile.ZipFile(archive) as z:
        assert len(z.namelist()) == 8
        z.extractall(folder)
    decoder = browser.new_page()
    decoder.set_content('<input type="file">')
    wav = read_output(decoder, folder / "guide-오디오.wav")
    print("WAV", wav, flush=True)
    a, g, b = wav["levels"]
    assert a > 0.04 and abs(g - 0.1) < 0.006 and abs(b - 0.03) < 0.006
    for mode in MOVIES:
        video = read_output(decoder, folder / f"guide-{mode}.webm")
        print(mode, video, flush=True)
        assert video["width"] == 960 and video["height"] == (1080 if mode.startswith("통합") else 540)
        assert abs(video["duration"] - wav["duration"]) < 0.06
        assert abs(video["videoTime"] - wav["duration"]) < 0.06
        assert all(abs(x - y) < 0.015 for x, y in zip(video["levels"], wav["levels"]))
        # Check both colored columns in the metrics and harmonic tables.
        has_table = min(video["table"]["green"], video["table"]["guide"]) > 450
        assert has_table == (TABLE in mode)
        if HARMONICS in mode:
            assert min(video["harmonics"]["green"], video["harmonics"]["guide"]) > 300
        if not mode.startswith("스펙트로그램-파형"):
            assert min(video["pitch"]["green"], video["pitch"]["guide"]) > 100
            assert video["pitch"]["guideWidth"] >= 90
        if mode != "피치-볼륨":
            assert min(video["guideSpectrum"]["light"], video["voiceSpectrum"]["light"]) > 100
            assert min(video["guideWave"]["guide"], video["voiceWave"]["green"]) > 100
            assert video["guideWave"]["guideWidth"] >= 90
    frames = math.ceil(wav["duration"] * 24 - 1e-8)
    assert page.evaluate("Object.values(encoded)") == [frames, 3 * frames, 3 * frames]
    tables = page.evaluate("tables")
    assert page.evaluate("full") == tables
    assert tables["combined"] == tables["spectrum"]
    assert len(tables["combined"]) == math.ceil(wav["duration"] * 8 - 1e-8)
    assert page.evaluate("measured") == len(tables["combined"])
    partials = page.evaluate("partials")
    assert partials["combined"] == partials["spectrum"]
    assert len(partials["combined"]) == len(tables["combined"])
    for key, hz in (("guide", 330), ("voice", 440)):
        values = tables["combined"][8][key]
        assert len(values) == 14 and abs(float(values[0]) - hz) < 5, values
        point = partials["combined"][8][key]
        assert abs(40 * (6000 / 40) ** point["peak"] - hz) < 8, point
        levels = point["levels"]
        assert len(levels) == 12 and abs(float(levels[0]) - float(levels[1]) - float(values[5])) < 0.2

    # Change the mix. Muting must preserve the graph, including a fresh
    # render on devices that do not prepare silent video during recording.
    title("내보내기").click()
    page.locator(".take-export summary").click()
    level(page, "가이드 보컬", 0)
    level(page, "반주", 0)
    choices.first.uncheck()
    choices.nth(1).check()
    path = download("muted.webm")
    assert path.suffix == ".webm"
    muted = read_output(decoder, path)
    print("Muted", muted, flush=True)
    assert muted["pitch"]["guide"] > 100
    assert muted["levels"][0] > 0.04 and max(muted["levels"][1:]) < 0.006
    assert page.evaluate("encoded.pitch") == (2 if deferred else 1) * frames

    # Reopening a saved lesson must work with no worker cache. Cancel a
    # combined render, then export a different selection without a stale download.
    page.reload()
    button("레슨 기록").click()
    button("열기").click()
    expect(page.locator(".now strong")).to_have_text("guide")
    title("내보내기").click()
    combined = page.get_by_role("checkbox", name="통합 영상", exact=True)
    combined.check()
    downloads = []
    page.on("download", lambda dl: downloads.append(dl.suggested_filename))
    action.click()
    button("취소").click()
    expect(combined).to_be_checked()
    expect(choices.first).to_be_checked()
    assert not downloads
    cancelled = page.evaluate("combinedRuns")
    assert len(cancelled) <= 1 and all(len(row) <= frames for row in cancelled)
    choices.first.uncheck()
    path = download("recalled.webm")
    assert len(downloads) == 1 and path.suffix == ".webm"
    result = read_output(decoder, path)
    assert result["height"] == 1080
    assert abs(result["levels"][1] - 0.175) < 0.006
    assert abs(result["duration"] - wav["duration"]) < 0.06
    assert abs(result["videoTime"] - wav["duration"]) < 0.06
    runs = page.evaluate("combinedRuns")
    assert runs[:-1] == cancelled
    assert runs[-1] == [round(i * 1_000_000 / 24) for i in range(frames)]
    assert page.evaluate("encoded.combined") == frames + sum(map(len, cancelled))
    assert len(downloads) == 1
    print("Cancelled, recalled and re-rendered", path.name, result["levels"], flush=True)
    assert not errors, errors


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(os.environ.get("STVORHY_EXPORT_DIR", tmp)).resolve()
    folder.mkdir(exist_ok=True, parents=True)
    tone(folder / "voice.wav", 440, 0.25)
    tone(folder / "guide.wav", 330, 0.25)
    tone(folder / "piano.wav", 107, 0.1)
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio", "--use-fake-device-for-media-stream",
              "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=" + str(folder/"voice.wav")],
    )
    run(browser, folder)
    browser.close()
