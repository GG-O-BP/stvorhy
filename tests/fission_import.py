"""Exercise imports against a simulated disposable Pod. Never contact Runpod."""

from array import array
import gzip
import hashlib
import io
import json
import math
import os
import shutil
import wave
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("STVORHY_URL", "http://127.0.0.1:1421").rstrip("/")
n = 44100 * 2


def tone(name, hz):
    raw = io.BytesIO()
    with wave.open(raw, "wb") as wav:
        wav.setparams((1, 2, 44100, n, "NONE", "PCM"))
        wav.writeframes(array("h", (int(4000 * math.sin(i * hz * 2 * math.pi / 44100)) for i in range(n))))
    return {"name": name + ".wav", "mimeType": "audio/wav", "buffer": raw.getvalue()}


def check(browser, mobile, local=False):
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
    model = "v1-Large" if mobile else "v1-Small"
    body = b""
    output = b""

    def intercept(route):
        nonlocal body, output, token, digest
        req = route.request
        parsed = urlsplit(req.url)
        path = parsed.path
        if req.url.startswith(origin + "/"):
            if path.startswith("/models/") or path.startswith("/api/engines"):
                models.append(path)
            return route.continue_()
        assert not local, "No external requests expected"
        if parsed.hostname == "api.runpod.io":
            assert req.headers["authorization"] == "Bearer " + key
            events.append(req.method)
            if req.method == "POST":
                assert key not in req.post_data
                config = req.post_data_json
                token = config["env"]["STVORHY_TOKEN"]
                assert config["cmd"][1] == "pod" and len(req.post_data) < 32000
                assert config["gpu"]["id"] == "NVIDIA A40"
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
            return route.fulfill(body="done:" + str(len(output)) if output else "setup")
        if path == "/analysis":
            assert hashlib.sha256(req.post_data_buffer).hexdigest() == digest
            assert b"onnxruntime-node" in gzip.decompress(req.post_data_buffer)
            return route.fulfill(status=204)
        if path == "/input/" + str(len(body)):
            body += req.post_data_buffer
            return route.fulfill(status=204)
        if path == "/run/" + str(len(body)):
            header, mix = body.split(b"\n", 1)
            choice = "vocals" if mobile else "all"
            assert header.decode().split() == [model, "high", choice, "1", mode, "-55", "ja"], header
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
                "lyrics": {"language": "ja", "cues": [{"text": "가", "t": 0.25}]},
            }
            output = array("f", [0.02] * n + ([] if mobile else [0.07] * n)).tobytes() + gzip.compress(
                json.dumps(result).encode()
            )
            return route.fulfill(status=202)
        assert path == "/output/0"
        return route.fulfill(body=output, content_type="application/octet-stream")

    page.route("**/*", intercept)
    page.goto(origin)

    box = page.locator("#import-runpod")
    method = page.locator("#import-method")
    separator = page.locator("#import-separator")
    effort = page.locator("#import-effort")
    gpu = page.locator("#runpod-gpu")

    def show():
        page.get_by_role("button", name="곡 불러오기", exact=True).first.click()

    def restored(use_pod):
        show()
        expect(method).to_have_value(mode)
        expect(separator).to_have_value(model)
        expect(effort).to_have_value("high")
        expect(box).to_be_checked(checked=use_pod)
        if use_pod:
            expect(gpu).to_have_value("NVIDIA A40")
        expect(page.locator("input[type=file]").first).to_have_value("")

    show()
    separator.select_option(model)
    method.select_option(mode)
    effort.select_option("high")
    expect(box).not_to_be_checked()
    box.check()
    expect(gpu).to_have_value("NVIDIA GeForce RTX 4090")
    gpu.select_option("NVIDIA A40")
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
        page.get_by_text("가이드에 한글 발음 표시").click()
    assert page.evaluate("key => !JSON.stringify(localStorage).includes(key)", key)
    assert not events
    submit.click()
    expect(page.locator(".now .saved")).to_be_visible(timeout=600000 if local else 15000)
    if not local:
        assert events[0] == "POST" and events[-1] == "DELETE" and events.count("POST") == 1, events
        assert not models, models
        assert page.evaluate(
            """async ({mobile, mode, model, n}) => {
            const get = r => new Promise(resolve => r.onsuccess = () => resolve(r.result))
            const db = await get(indexedDB.open('stvorhy-library'))
            const [info] = await get(db.transaction('songs').objectStore('songs').getAll())
            const tracks = await get(db.transaction('tracks').objectStore('tracks').get(info.id))
            db.close()
            const first = new Float32Array(await tracks.backing.arrayBuffer())[0]
            return info.separated === !mobile && tracks.guide.engine.includes(model + ' · High') &&
              tracks.guide.pitch.method === mode && tracks.guide.pitch.hz[0] === 220 &&
              info.lyrics.cues[0].text === '가' && tracks.backing.size === n*4 &&
              (mobile ? info.bedName === 'bed.wav' && tracks.reference.samples === n && Math.abs(first) < 0.001
                      : Math.abs(first - 0.07) < 0.001)
        }""",
            dict(mobile=mobile, mode=mode, model=model, n=n),
        )
    else:
        assert "/api/engines" in models
    restored(not local)
    expect(page.get_by_label("별도 반주 파일 사용")).to_be_checked(checked=mobile)
    expect(page.get_by_label("가이드에 한글 발음 표시")).to_be_checked(checked=not local)
    box.check()
    page.locator(".runpod-key").get_by_role("button", name="삭제", exact=True).click()
    expect(page.locator(".runpod-key button")).to_have_count(1)
    if not local:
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
    print("OK", "mobile" if mobile else "desktop", "local" if local else "mock Pod", flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"), args=["--disable-gpu"]
    )
    if os.environ.get("STVORHY_TEST_FISSION_LOCAL"):
        check(browser, False, True)
    else:
        check(browser, False)
        check(browser, True)
    browser.close()
