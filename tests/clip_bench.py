"""Production UI timings for the same 48 kHz Opus and VP8 selection. No user media."""

import json
import os
import subprocess
import wave
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import next_driver as driver
from next_driver import expect


def measure(path, side, port, pair):
    driver.url = f"http://127.0.0.1:{port}"
    with driver.demo(640, 850) as app:
        result = {"pair": pair, "side": side}
        t = app.tool
        app.open("N104")
        start = perf_counter()
        t.locator("input[type=file]").first.set_input_files(path)
        expect(t.locator("img")).to_have_count(2)
        result["preview"] = (perf_counter() - start) * 1000
        app.open("N116")
        t.locator("input[type=file]").first.set_input_files(path)
        app.field("자를 시작 (초)", 1.1)
        app.field("자를 끝 (초)", 7.1)
        expect(t.get_by_label("포함할 음성").locator("option")).to_have_count(2)
        for video, name in [(False, "wav"), (True, "webm")]:
            t.get_by_label("화면 포함 ·").set_checked(video)
            create = app.button("선택 범위만 만들기")
            # Playwright auto-waits can poll after the result is visible.
            # Record the actual click and the DOM change in the page too.
            create.evaluate(
                """(button, filename) => {
                window.clipElapsed = null
                button.addEventListener('click', () => {
                    const start = performance.now()
                    const observer = new MutationObserver(() => {
                        const ready = [...document.querySelectorAll('button:disabled')]
                          .some(el => el.textContent.includes(filename))
                        if (!ready) return
                        window.clipElapsed = performance.now() - start
                        observer.disconnect()
                    })
                    observer.observe(document.body, {childList:true, subtree:true, attributes:true})
                }, {capture:true, once:true})
            }""",
                "Stvorhy-clip." + name,
            )
            start = perf_counter()
            create.click()
            download = app.button("↓ Stvorhy-clip." + name)
            expect(download).to_be_disabled(timeout=30000)
            result[name] = (perf_counter() - start) * 1000
            result[name + "Dom"] = app.p.evaluate("window.clipElapsed")
            assert result[name + "Dom"] is not None
            t.get_by_label("앞뒤와 포함된 음성").check()
            with app.p.expect_download() as response:
                download.click()
            target = response.value.path()
            result[name + "Bytes"] = target.stat().st_size
            if not video:
                with wave.open(str(target)) as f:
                    assert f.getframerate() == 44100 and f.getnchannels() == 1
                    assert abs(f.getnframes() - 44100 * 6) <= 2
                    result["sha"] = sha256(f.readframes(f.getnframes())).hexdigest()
        print(json.dumps(result), flush=True)
        return result["sha"]


def main():
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--pairs", type=int, default=4)
    cli.add_argument("--old-port", type=int, default=1426)
    cli.add_argument("--new-port", type=int, default=1421)
    args = cli.parse_args()
    with TemporaryDirectory() as folder:
        path = Path(folder) / "clip.webm"
        subprocess.run(
            [
                os.getenv("FFMPEG", "ffmpeg"),
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:s=320x180:r=15:d=12,drawbox=c=red:w=160:h=100:t=fill:enable='between(t,1,5)'",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=220:sample_rate=48000:duration=12",
                "-c:v",
                "libvpx",
                "-c:a",
                "libopus",
                str(path),
            ],
            check=True,
        )
        cases = [("before", args.old_port), ("after", args.new_port)]
        reference = None
        for pair in range(args.pairs):
            for side, port in cases:
                digest = measure(path, side, port, pair)
                reference = reference or digest
                assert reference == digest
            cases.reverse()


if __name__ == "__main__":
    main()
