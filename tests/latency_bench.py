"""Compare builds on loopback with the same synthetic microphone and fresh profiles."""

import json
import math
import os
import shutil
import struct
import sys
import tempfile
import time
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright


def sample_usage(browser, page, seconds):
    """Only sample processes belonging to the isolated Chromium instance."""
    client = browser.new_browser_cdp_session()
    rows = []
    previous = {}
    try:
        started = time.monotonic()
        while True:
            elapsed = time.monotonic() - started
            processes = client.send("SystemInfo.getProcessInfo")["processInfo"]
            pss = 0
            times = {}
            for proc in processes:
                pid = proc["id"]
                times[pid] = proc["cpuTime"]
                try:
                    for line in (
                        Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines()
                    ):
                        if line.startswith("Pss:"):
                            pss += int(line.split()[1])
                            break
                except (FileNotFoundError, PermissionError, ProcessLookupError):
                    continue
            row = {"elapsed": elapsed, "pssKiB": pss or None}
            if rows:
                delta = sum(
                    max(0, t - previous.get(pid, t)) for pid, t in times.items()
                )
                row["cpuPct"] = 100 * delta / (elapsed - rows[-1]["elapsed"])
            previous = times
            rows.append(row)
            if elapsed >= seconds:
                return rows
            page.wait_for_timeout(min(5000, 1000 * (seconds - elapsed)))
    finally:
        client.detach()


def check(browser, port):
    page = browser.new_page(
        locale="ko-KR", viewport={"width": 1280, "height": 800}, service_workers="block"
    )
    try:
        page.add_init_script("""{
        const start = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
        navigator.mediaDevices.getUserMedia = async (...a) => {
          window.requested = performance.now()
          const result = await start(...a)
          window.opened = performance.now()
          return result
        }
        window.trace = []
        window.framesAt = []
        function watch(now) {
          framesAt.push(now)
          const note = document.querySelector('.note')
          if(!window.ready && document.querySelector('[title="마이크 모니터링"]:enabled')) window.ready=performance.now()
          if(note?.textContent === 'A4' && !window.a4) window.a4=performance.now()
          requestAnimationFrame(watch)
        }
        requestAnimationFrame(watch)
        const aw = window.AudioWorkletNode
        window.AudioWorkletNode = class extends aw {
          constructor(...args) {
            super(...args)
            if (args[1] === 'vocal-input') this.port.addEventListener('message',e=>{if(e.data.end)trace.push([e.data.end,performance.now(),(args[2]?.processorOptions?.ring?.slots[0]?.pcm.length??1024)/args[0].sampleRate,e.data.slot!=null])})
          }
        }
        }""")
        page.goto(f"http://127.0.0.1:{port}/")
        page.wait_for_function("!!window.ready", timeout=12000)
        page.get_by_title("마이크 모니터링", exact=True).click()
        page.wait_for_function("!!window.a4", timeout=12000)
        seconds = int(os.getenv("STVORHY_LONG_MONITOR", "0"))
        if seconds:
            usage = sample_usage(browser, page, seconds)
        else:
            usage = []
            page.wait_for_timeout(2100)
        result = page.evaluate("""() => {
         const frames=framesAt.filter(t=>t>a4)
         const interval=trace[0][2]
         return {ready, fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
          mic:opened-requested, requestToNote:a4-requested, packetToNote:a4-trace[0][1],
          fps:1000*(frames.length-1)/(frames.at(-1)-frames[0]),
          interval,shared:trace.filter(t=>t[3]).length,gaps:trace.filter(([t],i)=>i && Math.abs(t-trace[i-1][0]-interval)>1e-6).length,packets:trace.length,
          frameMs:frames.slice(1).map((t,i)=>t-frames[i]),heap:performance.memory?.usedJSHeapSize}
        }""")
        print(
            json.dumps(dict(port=port, browser=browser.version, usage=usage, **result)),
            flush=True,
        )
    finally:
        page.close()


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    filename = Path(tmp) / "test.wav"
    with wave.open(str(filename), "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", ""))
        f.writeframes(
            b"".join(
                struct.pack("<h", int(9000 * math.sin(2 * math.pi * 440 * i / 48000)))
                for i in range(48000 * 8)
            )
        )
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=[
            "--disable-gpu",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--use-file-for-fake-audio-capture=" + str(filename),
        ],
    )
    for i in range(int(sys.argv[1])):
        for port in sys.argv[2:] if i % 2 == 0 else sys.argv[2:][::-1]:
            check(browser, int(port))
    browser.close()
