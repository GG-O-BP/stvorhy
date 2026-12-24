"""Microphone pitch preview and delayed graph correction with a slow model load."""

import csv
import math
import os
import random
import shutil
import struct
import tempfile
import time
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def noisy_partials(path):
    sr = 44100
    rng = random.Random(2)

    def sample(i):
        phase = 2 * math.pi * 220 * i / sr
        # The fundamental is absent. H2, H3 and H4 are mixed with broadband noise.
        voice = sum(
            amp * math.sin(h * phase)
            for h, amp in [(2, 0.17), (3, 0.15), (4, 0.07)]
        )
        return struct.pack("<h", int(25000 * (voice + rng.uniform(-0.5, 0.5))))

    with wave.open(str(path), "wb") as f:
        f.setparams((1, 2, sr, 0, "NONE", "PCM"))
        f.writeframes(b"".join(sample(i) for i in range(5 * sr)))


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(tmp)
    audio = folder / "rough.wav"
    noisy_partials(audio)
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=[
            "--disable-gpu",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--use-file-for-fake-audio-capture=" + str(audio),
        ],
    )
    for width in [1280, 390]:
        page = browser.new_page(
            locale="ko-KR",
            viewport={"width": width, "height": 800},
            is_mobile=width < 500,
            has_touch=width < 500,
        )
        held = []
        page.route("**/swift-f0.onnx", lambda route: held.append(route))
        # Synchronize on the worker, since the audio clock can advance before
        # the first microphone buffer arrives on a busy machine.
        page.add_init_script("""
            window.points = []
            window.checked = []
            window.pitchStrokes = []
            const stroke = CanvasRenderingContext2D.prototype.stroke
            CanvasRenderingContext2D.prototype.stroke = function (...args) {
                // The thinner voice-coloured line below the pitch graph is volume.
                if (this.canvas.matches('.plot canvas') && this.lineWidth >= 2
                        && this.strokeStyle === getComputedStyle(this.canvas).getPropertyValue('--voice').trim())
                    pitchStrokes.push([this.lineWidth, this.getLineDash()])
                return stroke.apply(this, args)
            }
            window.Worker = class extends Worker {
                constructor(...args) {
                    super(...args)
                    this.addEventListener('message', ({data}) => {
                        if (data.frame?.level >= -55 && data.frame.t >= 0)
                            points.push(data.frame.t)
                        for (const f of data.refined ?? [])
                            if (f.t >= 0) checked.push(f.t)
                    })
                }
            }
        """)
        page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
        page.get_by_role("button", name="자유 연습").click()
        expect(page.locator(".note")).to_have_text("A3")
        expect(page.locator(".hz")).to_contain_text("≈")
        page.wait_for_function("points.length >= 40 && pitchStrokes.length")
        # On a cold start the independent pitch worker can still be starting
        # when the preview has drawn 40 samples. Wait for its request without
        # releasing it. The model must make exactly one request per page.
        deadline = time.monotonic() + 6
        while not held and time.monotonic() < deadline:
            page.wait_for_timeout(20)
        assert len(held) == 1, (width, len(held))
        assert page.evaluate("checked.length") == 0
        preview = page.evaluate("pitchStrokes.at(-1)")
        assert preview == [2, []], preview
        page.evaluate("pitchStrokes.length = 0")
        held[0].continue_()
        page.wait_for_function("checked.length >= 120")
        # A delayed model must catch up to live input and fill the backlog,
        # even when it returns the most recent window first.
        page.wait_for_function(
            """() => {
                const latest = Math.max(...checked)
                return points.at(-1) - latest < .35 && latest === points[checked.length - 1]
            }"""
        )
        times, expected = page.evaluate("[checked, points.slice(0, checked.length)]")
        times.sort()
        assert times == expected
        strokes = page.evaluate("pitchStrokes")
        assert [3, []] in strokes and preview in strokes
        assert all(not dash for _, dash in strokes)
        expect(page.locator(".note")).to_have_text("A3")
        page.get_by_role("button", name="모니터 중지").click()
        page.get_by_title("내보내기").click()
        page.get_by_label("모든 CSV에 기존 분석용 열 이름 사용").check()
        with page.expect_download() as download:
            page.locator("dialog button.list-row").filter(has_text="CSV").click()
        output = folder / "result.csv"
        download.value.save_as(output)
        with output.open(encoding="utf-8-sig") as f:
            rows = list(csv.DictReader(f))
        # The rendered track and the CSV use the same frames. Include the
        # part captured before the model was allowed to load.
        checked = {round(t, 4) for t in times[4:]}
        ready = [r for r in rows if float(r["time_s"]) in checked]
        assert len(ready) == len(checked)
        assert all(r["pitch_confidence"] for r in ready)
        hits = sum(214 < float(r["f0_Hz"] or 0) < 227 for r in ready)
        assert hits >= len(ready) * 0.95
        print(width, "px, 220 Hz recovered on", hits, "of", len(ready), "frames")
        page.close()
    browser.close()
