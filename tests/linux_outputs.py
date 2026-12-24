"""Measure actual Chrome setSinkId routing and system-initiated device loss.

Run only via linux_outputs.sh, which creates all PulseAudio devices in isolation.
"""
from array import array
from contextlib import contextmanager
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright, expect
from next_driver import UI, url


@contextmanager
def capture(page, folder):
    # Compare simultaneous recordings of both sinks. A successful API return
    # value or an output name in the DOM alone is no proof of separation.
    live = []
    result = []
    try:
        for name in ["Room", "Headphones"]:
            f = (folder / (name + ".raw")).open("wb+")
            process = subprocess.Popen([
                "parec", "--device=" + name + ".monitor", "--raw", "--channels=1",
                "--rate=48000", "--format=float32le", "--latency-msec=10",
            ], stdout=f)
            live.append((process, f))
        # Idle null sinks sometimes render their first buffer after two seconds.
        for _ in range(65):
            assert all(p.poll() is None for p, _ in live)
            if all(os.fstat(f.fileno()).st_size >= 24000 for p, f in live):
                break
            page.wait_for_timeout(100)
        else:
            raise AssertionError([os.fstat(f.fileno()).st_size for p, f in live])
        yield result
        page.wait_for_timeout(350)
    finally:
        for process, f in live:
            process.terminate()
            process.wait(timeout=5)
            with f:
                f.seek(0)
                raw = f.read()
                result.append(array("f", raw[:len(raw)//4*4]))
    for track in result:
        assert len(track) >= 24000, len(track)


def confirm_tone(tracks, channel, hz):
    sound = tracks[channel]
    leak = max(map(abs, tracks[1 - channel]))
    peak = max(map(abs, sound))
    # Estimate the fundamental using positive-going zero crossings after attack.
    first = next(i for i, x in enumerate(sound) if x > .008)
    rising = [i for i in range(first+200, first+3600) if sound[i-1] < 0 <= sound[i]]
    freq = 48000 * (len(rising)-1) / (rising[-1]-rising[0])
    print(f"{hz} Hz → {freq:.1f} Hz, peak {peak:.5f}, other channel {leak:.6f}")
    assert abs(freq-hz) < 2 and peak > .02 and leak < .0001


def test(a, module):
    page, t = a.p, a.tool
    # Use the regular choir and stage controls, then check the live route.
    a.open("N105")
    a.button("두 성부 예시 열기").click()
    a.textbutton("● 함께 부르기").click()
    expect(t).to_contain_text("이탈 후보", timeout=22000)
    a.open("N109")
    a.textbutton("현재 녹음을 공연 순서에 추가").click()
    a.open("N110")
    ear = t.get_by_label("개인 이어폰")
    with capture(page, a.folder) as main:
        a.textbutton("객석 출력 시험").click()
        expect(a.textbutton("객석 출력 시험")).to_contain_text("✓")
    confirm_tone(main, 0, 392)
    choose = t.get_by_label("392 Hz가 들린 객석 출력")
    if choose.count():
        expect(ear).to_have_count(0)
        choose.select_option(label="Audience")
    expect(ear).to_contain_text("InEar")
    expect(ear).not_to_contain_text("Audience")
    ear.select_option(label="InEar")
    if choose.count() and os.environ.get("STVORHY_TEST_LOST_EVENT") == "1":
        # The local change signal is mandatory for an anonymous default.
        # Neither output may play the private test if it is unavailable.
        page.route("**/api/stage-outputs", lambda route: route.fulfill(status=503))
        with capture(page, a.folder) as denied:
            a.textbutton("개인 출력 시험").click()
            expect(t.get_by_role("alert")).to_contain_text("pactl")
            expect(t.get_by_label("두 번째 소리")).to_have_count(0)
        assert max(max(map(abs, data)) for data in denied) < .0001
        page.unroute("**/api/stage-outputs")
        print("No watcher: neither device received the cue")
    with capture(page, a.folder) as private:
        a.textbutton("개인 출력 시험").click()
        expect(t.get_by_label("두 번째 소리")).to_be_visible()
    confirm_tone(private, 1, 784)
    t.get_by_label("두 번째 소리").check()
    expect(t).to_contain_text("개인 큐 사용 중")
    a.shot("separate-outputs")
    if choose.count() and os.environ.get("STVORHY_TEST_LOST_EVENT") != "1":
        def watching():
            # The isolated PID namespace contains only this check's processes.
            return subprocess.run(["pgrep", "-x", "pactl"], stdout=subprocess.DEVNULL).returncode == 0
        for leave in ("JP", "close"):
            assert watching()
            if leave == "JP":
                t.locator(".tool-head button").first.click()
                expect(a.button("개인 큐 끄기")).to_be_visible()
                a.open("JP")
            else:
                page.keyboard.press("Escape")
                expect(page.locator("dialog[open]")).to_have_count(0)
            for _ in range(50):
                if not watching():
                    break
                page.wait_for_timeout(60)
            assert not watching(), leave
            a.open("N110")
            expect(t).to_contain_text("개인 큐 꺼짐")
            a.textbutton("객석 출력 시험").click()
            choose.select_option(label="Audience")
            ear.select_option(label="InEar")
            a.textbutton("개인 출력 시험").click()
            t.get_by_label("두 번째 소리").check()
            expect(t).to_contain_text("개인 큐 사용 중")
        print("Watcher released on trainer entry and menu closure, both outputs retested")
    a.open("N111")
    t.get_by_label("공연 중 클릭").check()
    t.get_by_label("가이드 첫말").uncheck()
    a.button("저장하고 무대 열기").click()
    stage = page.get_by_role("region", name="공연 세트")
    expect(stage).to_contain_text("개인 큐 사용 중")
    with capture(page, a.folder) as playing:
        a.button("무대 재생").click()
        expect(a.button("무대 일시 정지")).to_be_visible()
        page.wait_for_timeout(1620)
    backing, clicks = playing
    # Count high-level samples in the two independent streams. A click
    # occupies a much smaller fraction of the recording than the piano.
    fractions = [sum(abs(x) > .005 for x in data)/len(data) for data in playing]
    print("Stage active fractions", fractions)
    assert fractions[0] > .1 and .003 < fractions[1] < .09
    assert max(map(abs, backing)) > .01 and max(map(abs, clicks)) > .04
    if os.environ.get("STVORHY_TEST_LOST_EVENT") == "1":
        print("Changing only the default without a browser event")
        subprocess.run(["pactl", "set-default-sink", "Headphones"], check=True)
        assert subprocess.check_output(["pactl", "get-default-sink"], text=True).strip() == "Headphones"
    else:
        print("Removing the private device")
        subprocess.run(["pactl", "unload-module", module], check=True)
    expect(stage).to_contain_text("개인 큐 꺼짐", timeout=4500)
    expect(a.button("무대 재생")).to_be_visible()
    a.shot("disconnected-earpiece")
    print("Distinct sinks, active stage clicks and OS-level interruption OK")


if __name__ == "__main__":
    base = Path(os.environ["PULSE_RUNTIME_PATH"])
    assert os.environ["PULSE_SERVER"] == f"unix:{base}/pulse" and (base/"pulse").is_socket()
    with tempfile.TemporaryDirectory(dir=base) as d, sync_playwright() as w:
        browser = w.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            ignore_default_args=["--mute-audio"],
        )
        p = browser.new_page(viewport=dict(width=640, height=864), locale="ko-KR",
                             permissions=["microphone"], service_workers="block")
        p.set_default_timeout(9000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        if os.environ.get("STVORHY_TEST_LOST_EVENT") == "1":
            print("Suppressing devicechange events to test the secondary guard")
            p.add_init_script("""navigator.mediaDevices?.addEventListener(
                "devicechange", e=>e.stopImmediatePropagation(), true
            )""")
        p.goto(url)
        p.locator(".studio").wait_for()
        app = UI(p, Path(d), errors)
        try:
            test(app, sys.argv[1])
            assert not errors, errors
        except Exception:
            print(errors, p.locator("body").inner_text()[-850:])
            app.shot("output-error")
            raise
        finally:
            browser.close()
