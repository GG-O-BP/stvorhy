"""Exercise the signed app and a separate virtual keyboard on a fresh, disposable emulator."""

import argparse
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

app = "com.ggobp.stvorhy"
device = "app.stvorhy.miditest"
parser = argparse.ArgumentParser()
parser.add_argument("serial")
parser.add_argument("keyboard", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
if not re.fullmatch(r"emulator-\d+", args.serial):
    raise SystemExit("Use the serial of a disposable Android emulator")
args.output.mkdir(exist_ok=True, parents=True)


def adb(*cmd):
    return subprocess.check_output(["adb", "-s", args.serial, *cmd], timeout=45)


def shell(*cmd):
    return adb("shell", *cmd).decode().strip()


def capture():
    xml = "/sdcard/Download/stvorhy-test-window.xml"
    for _ in range(8):
        try:
            shell("uiautomator", "dump", xml)
            root = ET.fromstring(adb("exec-out", "cat", xml))
            return [
                (
                    node.get("text") or node.get("content-desc") or "",
                    list(map(int, re.findall(r"\d+", node.get("bounds")))),
                )
                for node in root.iter("node")
                if node.get("package") == app
            ]
        except (ET.ParseError, subprocess.SubprocessError):
            time.sleep(0.6)
        finally:
            shell("rm", "-f", xml)
    raise RuntimeError("Android UI unavailable")


def hit(label, menu=False):
    for _ in range(9):
        for name, (x, y, right, bottom) in capture():
            if (
                (name == label or name.endswith(label))
                and 62 < y < (1040 if menu else 1520)
                and bottom <= 1558
                and bottom > y + 5
            ):
                shell("input", "tap", str((x + right) // 2), str((y + bottom) // 2))
                time.sleep(1)
                return
        if menu:
            shell("input", "swipe", "376", "980", "376", "550", "620")
        else:
            shell("input", "swipe", "431", "810", "431", "425", "540")
        time.sleep(0.6)
    raise RuntimeError(f"Could not find {label}")


def shot(name):
    args.output.joinpath(name + ".png").write_bytes(adb("exec-out", "screencap", "-p"))


def observe(*labels, seconds=35):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        names = [n for n, _ in capture()]
        if all(any(label in n for n in names) for label in labels):
            return
    raise AssertionError(
        [label for label in labels if not any(label in n for n in names)]
    )


if (
    shell("getprop", "ro.kernel.qemu") != "1"
    or "720x1600" not in shell("wm", "size")
    or "280" not in shell("wm", "density")
):
    raise SystemExit("This test requires a 720x1600 emulator at 280 dpi")
if device in shell(
    "pm", "list", "packages", device
) or "android.software.midi" not in shell("pm", "list", "features"):
    raise SystemExit(
        "Use an isolated MIDI-enabled device without a test instrument installed"
    )
if "Success" not in adb("install", "--no-incremental", str(args.keyboard)).decode():
    raise SystemExit("Test instrument installation failed")
try:
    shell("am", "force-stop", app)
    shell("am", "start", "-W", "-n", app + "/.MainActivity")
    time.sleep(7)
    observe("음형·청음", seconds=45)
    hit("음형·청음")
    hit("이 화면의 도구 찾기")
    hit("건반으로 음형 만들기", menu=True)
    shot("android-keys-before")
    hit("MIDI 건반 연결")
    observe("MIDI 입력 1개", "페달 밟음", "7반음", "392.0 Hz", " - 0 7", seconds=25)
    shot("android-keys")
    observe("페달 뗌", "한 음은 최대 9초")
    shot("android-released")
    hit("MIDI 설정")
    # Keep vertical navigation clear of the horizontally scrolling piano.
    shell("input", "swipe", "431", "810", "431", "425", "540")
    time.sleep(1)
    observe("입력 건반", "MIDI 채널", "페달 극성 반전", "MIDI 소리 끄기")
    shot("android-midi-route")
    hit("MIDI 소리 끄기")
    hit("MIDI 설정")
    print("Android MIDI running status, interleaved clock, both notes and pedal OK")
finally:
    adb("uninstall", device)
observe("MIDI 입력 0개")
shot("android-unplugged")
print("Android MIDI hot unplug OK")
