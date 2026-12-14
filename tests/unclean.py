"""Microphone pitch preview and delayed graph correction with a slow model load."""

import csv
import math
import os
import random
import shutil
import struct
import tempfile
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
        page.wait_for_function("points.length >= 40")
        assert len(held) == 1
        assert page.evaluate("checked.length") == 0
        held[0].continue_()
        page.wait_for_function("checked.length >= 120")
        times, expected = page.evaluate("[checked, points.slice(0, checked.length)]")
        assert times == expected
        expect(page.locator(".note")).to_have_text("A3")
        page.get_by_role("button", name="모니터 중지").click()
        page.get_by_title("내보내기").click()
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
