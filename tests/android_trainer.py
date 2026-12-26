"""Offline Korean UI on a disposable Android emulator with the signed app installed.

No host audio or camera, no permission or connectivity changes by this test.
Leave the synthetic take in the isolated test profile for inspection.
"""
import argparse
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

from android_audio import check, owner_pattern

base_package = "com.ggobp.stvorhy"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("serial")
parser.add_argument("output", type=Path)
parser.add_argument("--avd", required=True, help="Name of the disposable offline test AVD")
parser.add_argument("--trial-jp", action="store_true", help="Test the separate JP preview package")
args = parser.parse_args()
app = base_package + (".jp20261222" if args.trial_jp else "")
activity = app + "/" + base_package + ".MainActivity"
if not re.fullmatch(r"emulator-\d+", args.serial):
    parser.error("Use a test emulator")


def adb(*cmd):
    return subprocess.check_output(["adb", "-s", args.serial, *cmd], timeout=45)


def shell(*cmd):
    return adb("shell", *cmd).decode().strip()


def shot(name):
    (args.output / (name + ".png")).write_bytes(adb("exec-out", "screencap", "-p"))


def focused_ui():
    # On API 36 the active window may briefly have ID -1 even when a
    # WebView owns focus. Query the focused window on the primary display
    # explicitly. Never match a control behind a system permission prompt.
    raw = adb("exec-out", "uiautomator", "dump", "--windows", "/dev/tty")
    if b"</displays>" in raw:
        displays = ET.fromstring(raw.split(b"</displays>")[0] + b"</displays>")
        return displays.find("display[@id='0']/window[@focused='true']/hierarchy")
    if b"</hierarchy>" not in raw:
        raw = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    if b"</hierarchy>" in raw:
        return ET.fromstring(raw.split(b"</hierarchy>")[0] + b"</hierarchy>")
    return None


def require(*labels, stable=False, seconds=48, after_hold=False):
    last = None
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        # exec-out /dev/tty avoids old dumps after the accessibility bridge
        # restarts on rotation or an on-device permission prompt.
        root = focused_ui()
        if root is None:
            time.sleep(0.5)
            continue
        if after_hold:
            # Android can consume the long press itself. A selection action
            # bar should never block the next tap.
            assert not any(item.get("resource-id", "").endswith(
                ("/copy", "/selectAll", "/action_mode_bar", "/floating_toolbar_container"))
                for item in root.iter("node")), "Unexpected text selection menu"
        found = {}
        for node in root.iter("node"):
            if node.get("package") != app:
                continue
            name = (node.get("text") or "") + " " + (node.get("content-desc") or "")
            for label in labels:
                if label not in name or label in found:
                    continue
                x, y, r, b = map(int, re.findall(r"-?\d+", node.get("bounds")))
                if r > x and b > y:
                    found[label] = ((x + r) // 2, (y + b) // 2)
        if len(found) == len(labels) and (not stable or found == last):
            print("Visible", found, flush=True)
            return found
        last = found
    raise AssertionError(f"Visible controls missing in {labels}, detected {tuple(last or {})}")


def tap(xy):
    print("Tap", xy, flush=True)
    shell("input", "tap", *map(str, xy))


def audio(name, active):
    path = args.output / (name + ".txt")
    path.write_bytes(adb("exec-out", "dumpsys", "audio"))
    check(path, active, app)


def wait_for_input(name, limit=4):
    # The emulator may still be recreating its surface on rotation when
    # Android dispatches the tap. Poll for the transition, never tap twice.
    # Fail immediately on an incorrect source, route or multiple sessions.
    start = time.monotonic()
    owner = owner_pattern(app)
    path = args.output / (name + ".txt")
    while True:
        path.write_bytes(adb("exec-out", "dumpsys", "audio"))
        elapsed = time.monotonic() - start
        if (elapsed >= limit or any(
                owner.search(line) and re.match(r"\s*session:.*source client=", line)
                for line in path.read_text().splitlines())):
            check(path, True, app)
            print("First active sample after tap", name, round(elapsed, 2), "s", flush=True)
            return
        check(path, False, app)
        time.sleep(0.15)


def run():
    shell("am", "force-stop", app)
    shell("am", "start", "-W", "-n", activity)
    first = require("트레이닝")
    shot("home")
    tap(first["트레이닝"])
    tap(require("일본어 가창 트레이너")["일본어 가창 트레이너"])
    tap(require("다음 곡")["다음 곡"])
    song = "おかえりらぶっ！"
    # Some WebViews expose the selector's name, but not its current value.
    # Check this song's unique focus as well as the exact title once loaded.
    focus = "요음과 촉음"
    preview = require(focus, "건반 듣기", "이 소절로 시작")
    shot("picker")
    tap(preview["건반 듣기"])
    time.sleep(0.75)
    shot("piano")
    # A slow, stationary touch during playback used to open Copy / Share
    # over the button instead of applying the chosen phrase.
    x, y = map(str, preview["이 소절로 시작"])
    shell("input", "swipe", x, y, x, y, "780")
    record = "소절 녹음"
    # WebViews differ in whether a long hold alone activates the control.
    # Only press again while the phrase chooser is still on screen.
    try:
        ready = require(song, record, after_hold=True, seconds=5)
    except AssertionError as exc:
        if not str(exc).startswith("Visible controls missing"):
            raise
        start = "이 소절로 시작"
        ready = require(focus, start, stable=True, after_hold=True)
        shot("held")
        assert ready[start] == preview[start]
        tap(ready[start])
        require(song, record)
    shot("prepared")

    # Both changes used to recreate the activity, lose the phrase and leave
    # the native microphone executor closed, even with permission granted.
    shell("wm", "density", "320")
    require(song, record, "닫기", "사용법", stable=True)
    shot("density")
    shell("settings", "put", "system", "font_scale", "1.15")
    require(song, record, "닫기", stable=True)
    shot("font")
    shell("wm", "user-rotation", "lock", "1")
    require(record, "닫기", stable=True)
    shot("landscape")
    shell("wm", "user-rotation", "lock", "0")
    shell("settings", "put", "system", "font_scale", "1.0")
    time.sleep(1)
    tap(require(song, record, "닫기", stable=True)[record])
    wait_for_input("during")
    shot("recording")
    retry = "다시 부르기"
    controls = require(song, retry, "▶ 내 녹음", "닫기", stable=True)
    audio("after", False)
    shot("review")
    tap(controls[retry])
    wait_for_input("retry")
    time.sleep(0.5)
    # Leaving the activity must release the microphone rather than recording
    # in the background. Check again on returning to the app.
    shell("input", "keyevent", "KEYCODE_HOME")
    time.sleep(1.2)
    audio("background", False)
    shell("am", "start", "-W", "-n", activity)
    require(song)
    audio("resumed", False)
    shot("resume")
    print("Offline JP selection, density, font scale, rotation, capture, retry and release OK")



def require_test_profile(microphone=True):
    if (adb("emu", "avd", "name").decode().splitlines()[0] != args.avd
            or shell("getprop", "ro.kernel.qemu") != "1"
            or shell("settings", "get", "global", "airplane_mode_on") != "1"
            or shell("settings", "get", "global", "wifi_on") != "0"
            or not shell("wm", "size").endswith("720x1600")
            or not shell("wm", "density").endswith("280")
            or shell("wm", "user-rotation") != "free"
            or shell("settings", "get", "system", "font_scale") != "1.0"
            or (microphone and "android.permission.RECORD_AUDIO: granted=true" not in shell("dumpsys", "package", app))):
        raise SystemExit("Use a disposable offline Korean emulator at 720x1600 / 280 dpi, default text size, free rotation and requested mic access")


if __name__ == "__main__":
    require_test_profile()
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        run()
    except (Exception, SystemExit):
        shot("error")
        raise
    finally:
        shell("wm", "user-rotation", "free")
        shell("settings", "put", "system", "font_scale", "1.0")
        shell("wm", "density", "280")
