"""Exercise imports against a simulated disposable Pod. Never contact Runpod."""

from array import array
import base64
import gzip
import hashlib
import io
import json
import math
import os
import shutil
import wave
from urllib.parse import urlsplit
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("STVORHY_URL", "http://127.0.0.1:1421").rstrip("/")
n = 44100 * 2


def tone(name, hz):
    raw = io.BytesIO()
    with wave.open(raw, "wb") as wav:
        wav.setparams((1, 2, 44100, n, "NONE", "PCM"))
        wav.writeframes(array("h", (int(4000 * math.sin(i * hz * 2 * math.pi / 44100)) for i in range(n))))
    return {"name": name + ".wav", "mimeType": "audio/wav", "buffer": raw.getvalue()}


def check(browser, mobile, local=False, with_reverb=False, bgv=False, no_lyrics=False, duet=False):
    config = (
        dict(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            user_agent="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/138 Mobile",
        )
        if mobile
        else {}
    )
    page = browser.new_page(locale="ko-KR", service_workers="block", **config)
    page.set_default_timeout(12000)
    errors, events, models = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: print(msg.text[:150], flush=True) if msg.type == "error" else None)
    key = "mock-account-credential"
    token = ""
    digest = ""
    mode = "swift" if mobile or local else "split"
    model = "v1-Large" if with_reverb or bgv or duet else "v1-Small"
    chosen_gpu = "NVIDIA GeForce RTX 5090" if duet and mobile else "NVIDIA A40"
    body = b""
    output = b""
    inspect_progress = duet and not local
    setup_seen = False
    pitch_model = "SwiftF0" if mobile else "Mamba B + MF-TFA B"
    analysis_steps = [
        ("weights:1048576:3618005671", "분리 모델 다운로드", "Runpod"),
        ("separate:31:122", "보컬 분리", "Stem Fission v1-Large"),
    ]
    if bgv:
        analysis_steps.append(("bgv:4:12", "백보컬 분리", "Gabox Karaoke HY"))
    if with_reverb:
        analysis_steps.append(("dereverb:5:8", "리버브 분리", "gilliaan DeEffect"))
    analysis_steps += [
        ("duet:7:11", "듀엣 분리", "UNMIXX"),
        ("pitch", "피치 검출", pitch_model),
        ("pitchB", "피치 검출 B", pitch_model),
    ]

    def intercept(route):
        nonlocal body, output, token, digest
        req = route.request
        parsed = urlsplit(req.url)
        path = parsed.path
        if req.url.startswith(origin + "/"):
            if path.startswith("/models/") or path.startswith("/api/engines"):
                models.append(path)
                if not local:
                    assert events and events[-1] == "DELETE", (events, path)
            return route.continue_()
        assert not local, "No external requests expected"
        if parsed.hostname == "api.runpod.io":
            assert req.headers["authorization"] == "Bearer " + key
            if path == "/v2/pods/testpod/logs":
                assert req.method == "GET" and req.headers["accept"] == "text/event-stream"
                return route.fulfill(content_type="text/event-stream", body='data: {"line":"Stvorhy install:torch"}\n\n')
            events.append(req.method)
            if req.method == "POST":
                assert key not in req.post_data
                config = req.post_data_json
                token = config["env"]["STVORHY_TOKEN"]
                assert config["env"]["STVORHY_MODEL"] == model
                assert config["cmd"][1] == "pod" and len(req.post_data) < 32000
                assert b"def unmixx(" in gzip.decompress(base64.b64decode(config["cmd"][0]))
                assert config["gpu"]["id"] == chosen_gpu
                assert config["cloud"] == ("COMMUNITY" if duet else "SECURE")
                assert config["restarts"]["terminateOnExit"]
                digest = config["cmd"][2]
                return route.fulfill(json={"id": "testpod"})
            assert path == "/v2/pods/testpod"
            if req.method == "GET":
                return route.fulfill(json={"status": "RUNNING"})
            return route.fulfill(status=204)
        assert parsed.hostname == "testpod-8000.proxy.runpod.net"
        assert token and req.headers["authorization"] == "Bearer " + token
        events.append(path)
        if path == "/status":
            # Hold each phase until the browser has actually rendered its meter.
            if inspect_progress and not setup_seen:
                return route.fulfill(body="install:cuda")
            if inspect_progress and output and analysis_steps:
                return route.fulfill(body="running:" + analysis_steps[0][0])
            return route.fulfill(body="done:" + str(len(output)) if output else "setup")
        if path == "/analysis":
            assert hashlib.sha256(req.post_data_buffer).hexdigest() == digest
            assert b"onnxruntime-node" in gzip.decompress(req.post_data_buffer)
            return route.fulfill(status=204)
        if path == "/input/" + str(len(body)):
            if inspect_progress:
                expect(page.locator(".pod-model")).to_have_text("Runpod")
            body += req.post_data_buffer
            return route.fulfill(status=204)
        if path == "/run/" + str(len(body)):
            header, mix = body.split(b"\n", 1)
            choice = "vocals" if mobile else "all"
            options = [model, "high", choice, "1", mode, "-55"]
            if bgv:
                options.append("gabox")
            if with_reverb:
                options.append("deeffect")
            if duet:
                options.append("unmixx")
            assert header.decode().split() == options, header
            assert len(mix) == 4 * n
            frames = [
                {
                    "t": i * 0.016,
                    "hz": 220,
                    "level": -20,
                    "peak": -16,
                    "clarity": 0.95,
                    "ring": 0.2,
                    "air": 0.1,
                    "center": 500,
                }
                for i in range(125)
            ]
            count = 125 if mobile else 200
            result = {
                "frames": frames,
                "pitch": {"method": mode, "hz": [220] * count, "confidence": [0.95] * count, "solo": False},
            }
            samples = array("f", [0.02] * n)
            if not mobile:
                samples.extend([0.07] * n)
            if bgv:
                samples.extend([0.13] * n)
            if with_reverb:
                samples.extend([0.04] * n)
            if duet:
                # The leads trade dynamics while singing the same sustained note.
                for i, f in enumerate(frames):
                    f["level"] = -12 if i < 62 else -48
            analysis = gzip.compress(json.dumps(result).encode())
            if duet:
                samples.extend([0.01] * n)
                for i, f in enumerate(frames):
                    f["hz"] = 330 if i < 40 else 220 if i < 80 else 0 if 95 <= i < 108 else 165
                    f["level"] = -48 if i < 62 else -12
                result["pitch"]["hz"] = [330] * count
                analysis = len(analysis).to_bytes(4, "little") + analysis + gzip.compress(json.dumps(result).encode())
            output = samples.tobytes() + analysis
            return route.fulfill(status=202)
        assert path == "/output/0"
        if inspect_progress:
            expect(page.locator(".pod-model")).to_have_text("Runpod")
        return route.fulfill(body=output, content_type="application/octet-stream")

    page.route("**/*", intercept)
    page.goto(origin)

    box = page.locator("#import-runpod")
    method = page.locator("#import-method")
    separator = page.locator("#import-separator")
    effort = page.locator("#import-effort")
    dereverb = page.locator("#import-dereverb")
    leads = page.locator("#import-unmixx")
    choir = page.locator("#import-bgv")
    gpu = page.locator("#runpod-gpu")

    def show():
        page.get_by_role("button", name="곡 불러오기", exact=True).first.click()

    def restored(use_pod):
        show()
        expect(method).to_have_value(mode)
        expect(separator).to_have_value(model)
        expect(effort).to_have_value("high")
        if model == "v1-Large":
            expect(dereverb).to_be_checked(checked=with_reverb)
            expect(choir).to_be_checked(checked=bgv)
            expect(leads).to_be_checked(checked=duet)
            expect(method.locator("option[value=split]")).to_have_text("분리 후 · Mamba B + MF-TFA B")
        else:
            expect(dereverb).to_have_count(0)
            expect(choir).to_have_count(0)
        expect(box).to_be_checked(checked=use_pod)
        if use_pod:
            expect(gpu).to_be_enabled()
            expect(gpu).to_have_value(chosen_gpu)
            expect(page.locator("#runpod-cloud")).to_have_text("Community" if duet else "Secure")
        expect(page.locator("input[type=file]").first).to_have_value("")

    show()
    expect(dereverb).to_have_count(0)
    separator.select_option("v1-Large")
    expect(dereverb).not_to_be_checked()
    expect(choir).not_to_be_checked()
    expect(leads).not_to_be_checked()
    if duet:
        leads.check()
    expect(page.get_by_text("Gabox Karaoke HY")).to_be_visible()
    expect(page.get_by_text("gilliaan DeEffect")).to_be_visible()
    if with_reverb:
        dereverb.check()
    if bgv:
        choir.check()
    separator.select_option("v1-Small")
    expect(dereverb).to_have_count(0)
    expect(choir).to_have_count(0)
    expect(leads).to_have_count(0)
    separator.select_option(model)
    method.select_option(mode)
    effort.select_option("high")
    expect(box).not_to_be_checked()
    box.check()
    expect(gpu).to_be_enabled()
    expect(gpu).to_have_value("NVIDIA GeForce RTX 4090")
    gpu.select_option(chosen_gpu)
    if duet:
        leads.uncheck()
        expect(gpu).to_have_value(chosen_gpu)
        expect(page.locator("#runpod-cloud")).to_have_text("Secure")
        leads.check()
        expect(gpu).to_be_enabled()
        expect(gpu).to_have_value(chosen_gpu)
        expect(page.locator("#runpod-cloud")).to_have_text("Community")
    password = page.locator("#runpod-key")
    password.fill(key)
    page.locator(".runpod-key button").first.click()
    expect(password).to_have_value("")
    expect(password).to_have_attribute("placeholder", "••••••••")
    page.reload()
    restored(True)
    box.uncheck()
    page.locator("input[type=file]").first.set_input_files(tone("mix", 220))
    submit = page.locator(".import-action .primary")
    if mobile:
        expect(submit).to_be_disabled()
        page.get_by_text("별도 반주 파일 사용").click()
        page.locator("input[type=file]").last.set_input_files(tone("bed", 107))
    if not local:
        box.check()
        expect(password).to_have_value("")
        expect(password).to_have_attribute("placeholder", "••••••••")
        if not no_lyrics:
            page.get_by_text("가이드에 한글 발음 표시").click()
    assert page.evaluate("key => !JSON.stringify(localStorage).includes(key)", key)
    assert not events
    submit.click()
    if inspect_progress:
        panel = page.locator(".pod-progress")
        heading = panel.locator(".pod-model")
        current = panel.locator('[aria-current="step"]')
        bar = panel.get_by_role("progressbar")
        expect(current).to_have_text("GPU 준비")
        expect(bar).to_have_attribute("aria-label", "GPU 연결 확인")
        expect(bar).to_have_attribute("aria-valuetext", "2 / 7 단계 완료")
        expect(heading).to_have_text("Runpod")
        assert not body
        setup_seen = True
        expect(current).to_have_text("분석")
        while analysis_steps:
            phase, label, engine = analysis_steps[0]
            expect(bar).to_have_attribute("aria-label", label)
            expect(heading).to_have_text(engine)
            if phase.startswith("separate:"):
                expect(bar).to_have_attribute("aria-valuetext", "31 / 122 구간")
                expect(panel.locator(".pod-reading")).to_contain_text("25%")
            assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
            analysis_steps.pop(0)
    expect(page.locator(".now .saved")).to_be_visible(timeout=600000 if local else 60000)
    if not local:
        assert events[0] == "POST" and events[-1] == "DELETE" and events.count("POST") == 1, events
        if no_lyrics:
            assert not models, models
        else:
            assert "/models/zipa.txt" in models and "/models/romaji.onnx" in models, models
        assert page.evaluate(
            """async ({mobile, withReverb, mode, model, n, bgv, noLyrics, duet}) => {
            const get = r => new Promise(resolve => r.onsuccess = () => resolve(r.result))
            const db = await get(indexedDB.open('stvorhy-library'))
            const [info] = await get(db.transaction('songs').objectStore('songs').getAll())
            const tracks = await get(db.transaction('tracks').objectStore('tracks').get(info.id))
            db.close()
            const first = new Float32Array(await tracks.backing.arrayBuffer())[0]
            const wet = tracks.wetGuide && new Float32Array(await tracks.wetGuide.arrayBuffer())
            const choir = tracks.bgv && new Float32Array(await tracks.bgv.arrayBuffer())
            return !!info.hasDuet === duet && !!tracks.duet === duet &&
              (!duet || (tracks.duet.samples.size === n*4 && tracks.duet.frames[0].hz === 330 &&
                tracks.duet.pitch.afterSeparation && tracks.guide.frames[0].hz === 220 &&
                tracks.duet.engine.includes('UNMIXX') && info.mix.duet === 0.65 && info.mix.guide === 0.65)) &&
              !!choir === bgv && !!info.hasBgv === bgv &&
              (!bgv || (choir.length === n && Math.abs(choir[0] - 0.13) < 0.001 &&
                tracks.guide.engine.includes('Gabox Karaoke HY') && info.mix.bgv === 0.85)) &&
              !!tracks.guide.pitch.afterSeparation === (model === 'v1-Large') &&
              info.separated === !mobile && tracks.guide.engine.includes(model + ' · High') &&
              !!info.hasReverb === withReverb && !!wet === withReverb &&
              (!withReverb || (wet.length === n && Math.abs(wet[0] - (duet ? 0.03 : 0.04)) < 0.001 &&
                tracks.guide.engine.includes('gilliaan DeEffect'))) &&
              tracks.guide.pitch.method === mode && tracks.guide.pitch.hz[0] === 220 &&
              (noLyrics ? !info.lyrics && !tracks.guide.fallback : !info.lyrics || info.lyrics.language === 'ja') && tracks.backing.size === n*4 &&
              (mobile ? info.bedName === 'bed.wav' && tracks.reference.samples === n && Math.abs(first) < 0.001
                      : Math.abs(first - 0.07) < 0.001)
        }""",
            dict(mobile=mobile, withReverb=with_reverb, mode=mode, model=model, n=n, bgv=bgv, noLyrics=no_lyrics, duet=duet),
        )
    else:
        assert "/api/engines" in models
    if duet:
        expect(page.locator(".duet-notes b")).to_have_text(["A3", "E4"])
        graph = page.locator(".pitch canvas").first
        # Both pitches must be present in every column of a unison. Check
        # the nearby level ink independently of the optional dB graph.
        def contours():
            return graph.evaluate("""el => {
                const {width: w, height: h} = el
                const data = el.getContext('2d').getImageData(0, 0, w, h).data
                const xAt = t => Math.round(48 + (w - 58) * t / 2)
                const bands = [0, 0, 0, 0]
                for (let x = xAt(.78); x <= xAt(1.2); x++) {
                    let a = -1, b = -1
                    for (let y = 0; y < h * .75; y++) {
                        const i = 4 * (y * w + x)
                        if (data[i+3] < 220) continue
                        if (data[i] < 130 && data[i+1] > 180 && data[i+2] > 220) a = y
                        if (data[i] > 225 && data[i+1] > 125 && data[i+1] < 200 && data[i+2] < 130) b = y
                    }
                    if (a < 0 || b < 0 || b - a > 6) return {missing: x, a, b}
                    if (x >= xAt(.94) && x < xAt(1.06)) continue
                    const offset = x < xAt(1) ? 0 : 2
                    for (let dy = 6; dy < 14; dy++) {
                        const top = 4 * ((a - dy) * w + x), bottom = 4 * ((b + dy) * w + x)
                        if ((data[top+2] - data[top]) * data[top+3] / 255 > 18) bands[offset]++
                        if ((data[bottom] - data[bottom+2]) * data[bottom+3] / 255 > 18) bands[offset + 1]++
                    }
                }
                return bands
            }""")

        def check_levels():
            bands = contours()
            assert isinstance(bands, list), bands
            a_loud, b_quiet, a_quiet, b_loud = bands
            assert a_loud > a_quiet + 12 and b_loud > b_quiet + 12, bands

        expect(page.get_by_role("slider", name="볼륨 그래프 높이")).to_have_count(0)
        check_levels()
        key_button = page.locator(".ink-key")
        for style in ("폭", "입자", "선", "번짐"):
            key_button.click()
            expect(key_button).to_have_attribute("title", "강약 표시 바꾸기 · " + style)
            if style == "선":
                assert contours() == [0, 0, 0, 0]
            else:
                check_levels()

        def select(lead):
            return page.get_by_role("button", name=f"보컬 {lead} 피치", exact=True)

        def visible():
            return graph.evaluate("""el => {
                const {width: w, height: h} = el
                const data = el.getContext('2d').getImageData(0, 0, w, h).data
                let cyan = 0, orange = 0
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i+3] < 220) continue
                    if (data[i] < 130 && data[i+1] > 180 && data[i+2] > 220) cyan++
                    if (data[i] > 225 && data[i+1] > 125 && data[i+1] < 200 && data[i+2] < 130) orange++
                }
                return [cyan > 100, orange > 100]
            }""")

        for lead in ("A", "B"):
            expect(select(lead)).to_have_attribute("aria-pressed", "true")
        select("A").click()
        expect(select("A")).to_have_attribute("aria-pressed", "false")
        expect(page.locator(".duet-notes b")).to_have_text(["E4"])
        assert visible() == [False, True]
        # An actual rest still breaks B, unlike an uninterrupted unison.
        assert graph.evaluate("""el => {
            const x = Math.round(48 + (el.width - 58) * .81)
            const p = el.getContext('2d').getImageData(x, 0, 1, el.height).data
            for(let i=0; i<p.length; i+=4)
              if (p[i] > 225 && p[i+1] < 200 && p[i+2] < 130 && p[i+3] > 220) return false
            return true
        }""")
        select("B").click()
        assert visible() == [False, False]
        select("A").click()
        expect(page.locator(".duet-notes b")).to_have_text(["A3"])
        assert visible() == [True, False]
        select("B").click()
        check_levels()
        expect(page.locator(".timeline input")).to_have_value("0")
    page.get_by_title("트랙 믹서").click()
    a = page.locator(".track-level[data-track=guide] input")
    b = page.locator(".track-level[data-track=duet] input")
    expect(b).to_have_count(1 if duet else 0)
    if duet:
        expect(a).to_have_value("0.65")
        expect(b).to_have_value("0.65")
        page.get_by_role("button", name="보컬 A 음소거", exact=True).click()
        expect(a).to_have_value("0")
        expect(b).to_have_value("0.65")
        b.fill("0.38")
        expect(a).to_have_value("0")
    level = page.locator(".track-level[data-track=reverb] input")
    expect(level).to_have_count(1 if with_reverb else 0)
    harmony = page.locator(".track-level[data-track=bgv] input")
    expect(harmony).to_have_count(1 if bgv else 0)
    if bgv:
        expect(harmony).to_have_value("0.85")
        page.get_by_role("button", name="백보컬 음소거").click()
        expect(harmony).to_have_value("0")
        harmony.fill("0.31")
    if with_reverb:
        expect(level).to_have_value("0")
        level.fill("0.43")
    page.get_by_title("닫기", exact=True).click()
    if duet:
        check_levels()
    if with_reverb or bgv or duet:
        # Closing the mixer commits a second, asynchronous library transaction.
        expect(page.locator(".now .saved")).to_be_visible()
        page.reload()
        page.get_by_role("button", name="곡 보관함", exact=True).click()
        expect(page.locator(".saved-song .download-track")).to_have_count(3 if with_reverb else 2)
        if bgv:
            with page.expect_download() as item:
                page.get_by_role("button", name="백보컬 포함 반주 다운로드").click()
            wav = item.value.path().read_bytes()
            assert len(wav) == 58 + n * 4
            pcm = array("f", wav[58:])
            assert abs(pcm[0] - (0.13 if mobile else 0.2)) < 0.0001
        page.locator(".saved-song").get_by_role("button", name="열기", exact=True).click()
        page.get_by_title("트랙 믹서").click()
        if duet:
            expect(a).to_have_value("0")
            expect(b).to_have_value("0.38")
        if with_reverb:
            expect(level).to_have_value("0.43")
        if bgv:
            expect(harmony).to_have_value("0.31")
        page.get_by_title("닫기", exact=True).click()
    restored(not local)
    expect(page.get_by_label("별도 반주 파일 사용")).to_be_checked(checked=mobile)
    expect(page.get_by_label("가이드에 한글 발음 표시")).to_be_checked(checked=not local and not no_lyrics)
    box.check()
    page.locator(".runpod-key").get_by_role("button", name="삭제", exact=True).click()
    expect(page.locator(".runpod-key button")).to_have_count(1)
    if not local:
        if no_lyrics:
            page.get_by_label("가이드에 한글 발음 표시").check()
        page.get_by_role("button", name="다국어", exact=True).click()
        page.get_by_label("별도 반주 파일 사용").check()
        page.get_by_label("원곡과 동일한 반주").check()
        page.get_by_role("button", name="YouTube", exact=True).first.click()
        page.get_by_label("곡 YouTube 주소", exact=True).fill("https://youtu.be/abc12345678")
        page.reload()
        show()
        expect(page.get_by_label("곡 YouTube 주소", exact=True)).to_have_value("")
        expect(method).to_be_disabled()
        expect(method).to_have_value("swift")
        expect(page.get_by_role("button", name="다국어", exact=True)).to_have_attribute(
            "aria-pressed", "true"
        )
        page.get_by_label("원곡과 동일한 반주").uncheck()
        expect(method).to_have_value(mode)
        expect(separator).to_have_value(model)
        expect(box).to_be_checked()
        box.uncheck()
        page.reload()
        show()
        expect(box).not_to_be_checked()
        box.check()
    else:
        page.reload()
        restored(True)
    expect(password).not_to_have_attribute("placeholder", "••••••••")
    assert page.evaluate("""async () => {
        const get = r => new Promise(resolve => r.onsuccess = () => resolve(r.result))
        const db = await get(indexedDB.open('stvorhy-credentials'))
        const count = await get(db.transaction('keys').objectStore('keys').count())
        db.close()
        return count === 0
    }""")
    assert not errors, errors
    page.close()
    print("OK", "mobile" if mobile else "desktop", "local" if local else "mock Pod", model, flush=True)


def failure_history(browser, width=390, height=844, lang="ko", mount_error=False):
    page = browser.new_page(
        locale=lang, service_workers="block", viewport={"width": width, "height": height},
        is_mobile=width < 500, has_touch=width < 500,
    )
    page.set_default_timeout(10000)
    errors, deleted, restarts = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    key = "mock-account-credential"
    token = ""
    current = ""
    first_issue = "컨테이너 시작 오류" if mount_error else "CUDA 999"

    def intercept(route):
        nonlocal token, current
        req = route.request
        parsed = urlsplit(req.url)
        if req.url.startswith(origin + "/"):
            return route.continue_()
        if parsed.hostname == "api.runpod.io":
            assert req.headers["authorization"] == "Bearer " + key
            if parsed.path.endswith("/action"):
                assert parsed.path == "/v2/pods/fake-pod-0/action"
                assert req.method == "POST" and req.post_data_json == {"action": "restart"}
                assert not deleted and not restarts
                restarts.append(current)
                return route.fulfill(status=204)
            if req.method == "POST":
                assert parsed.path == "/v2/pods"
                settings = req.post_data_json
                assert settings["cloud"] == "COMMUNITY"
                assert settings["gpu"] == {
                    "id": "NVIDIA GeForce RTX 4090", "count": 1, "minCudaVersion": "12.8",
                }
                token = req.post_data_json["env"]["STVORHY_TOKEN"]
                current = "fake-pod-" + str(len(deleted))
                return route.fulfill(json={"id": current, "cudaVersion": "13.2"})
            if parsed.path.endswith("/logs"):
                if mount_error and not deleted:
                    def event(line):
                        return "data: " + json.dumps({"source": "system", "line": line}) + "\n\n"

                    return route.fulfill(
                        content_type="text/event-stream",
                        body=event("private-layer Extracting") * 2600
                        + event("start container for test: begin")
                        + event("error starting container: OCI runtime create failed: "
                                "failed to set MOUNT_ATTR_IDMAP on /dev/null: invalid argument"),
                    )
                return route.fulfill(status=403)
            assert parsed.path == "/v2/pods/" + current
            if req.method == "DELETE":
                deleted.append(current)
                return route.fulfill(status=204)
            return route.fulfill(json={"status": "RUNNING", "actions": ["restart"]})
        assert parsed.hostname == current + "-8000.proxy.runpod.net"
        assert req.headers["authorization"] == "Bearer " + token
        assert parsed.path == "/status", "No upload before successful installation"
        if mount_error and not deleted:
            return route.fulfill(status=502)
        return route.fulfill(body="error:cuda:uvm:0:0:999" if not deleted else "error:audio:version:1:0")

    def show():
        label = {"ko": "곡 불러오기", "en": "Import song", "ja": "曲を読み込む"}[lang]
        page.get_by_role("button", name=label, exact=True).first.click()

    def shot(name):
        if root := os.environ.get("STVORHY_SHOTS"):
            page.screenshot(path=Path(root) / f"pod-{name}-{width}-{lang}.png")

    page.route("**/*", intercept)
    page.goto(origin)
    show()
    page.locator("#import-separator").select_option("v1-Large")
    page.locator("#import-unmixx").check()
    page.locator("#import-runpod").check()
    page.locator("#runpod-key").fill(key)
    page.locator("input[type=file]").first.set_input_files(tone("private-track", 220))
    history = page.locator(".pod-failures")
    expect(history).to_have_count(0)
    # Restart the original container once. Another paid allocation must
    # require an explicit second import, preserving the selected input.
    page.locator(".import-action .primary").click()
    expect(history.locator("li [data-cleanup=deleted]")).to_have_count(1)
    expect(page.locator(".loading")).to_have_count(0)
    assert deleted == restarts == ["fake-pod-0"]
    page.locator(".import-action .primary").click()
    expect(history.locator("summary")).to_contain_text("torchaudio")
    expect(history.locator("li [data-cleanup=deleted]")).to_have_count(2)
    assert deleted == ["fake-pod-0", "fake-pod-1"]
    stored = page.evaluate("JSON.stringify(localStorage)")
    assert all(s not in stored for s in [key, token, "private-track", "private-layer", "MOUNT_ATTR_IDMAP"])
    page.reload()
    show()
    summary = history.locator("summary")
    expect(summary).to_contain_text("torchaudio")
    summary.evaluate("el=>el.scrollIntoView({block:'center'})")
    page.wait_for_timeout(350)
    shot("summary")
    summary.click()
    expect(history.locator("li")).to_have_count(2)
    expect(history.locator("li").first).to_contain_text("RTX 4090 · Community")
    expect(history.locator("li").first).to_contain_text("exit 1")
    expect(history.locator("li").last).to_contain_text(first_issue)
    expect(history.locator("code")).to_have_text(["fake-pod-1", "fake-pod-0"])
    history.evaluate("el=>el.scrollIntoView({block:'center'})")
    assert history.evaluate("el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth")
    shot("details")
    history.get_by_role("button").click()
    expect(history).to_have_count(0)
    page.reload()
    show()
    expect(page.locator("#runpod-key")).to_have_attribute("placeholder", "••••••••")
    expect(history).to_have_count(0)
    assert not errors, errors
    page.close()
    print("OK Runpod error history", lang, width, first_issue, flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"), args=["--disable-gpu"]
    )
    if os.environ.get("STVORHY_TEST_FISSION_LOCAL"):
        check(browser, False, True)
    else:
        failure_history(browser)
        failure_history(browser, width=360, mount_error=True)
        check(browser, False)
        check(browser, False, with_reverb=True)
        check(browser, False, bgv=True, no_lyrics=True)
        check(browser, False, bgv=True, with_reverb=True)
        check(browser, True, with_reverb=True, bgv=True)
        check(browser, True, no_lyrics=True)
        check(browser, False, duet=True, no_lyrics=True)
        check(browser, True, duet=True, no_lyrics=True, with_reverb=True, bgv=True)
    browser.close()
