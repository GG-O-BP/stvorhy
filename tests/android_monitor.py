"""Measure the input state after a single stop tap on an offline test emulator.

Run on the disposable Korean test profile used by android_trainer.py with the
emulator's host microphone off. No installation, permission or route changes.
"""
import re
import time

from android_audio import check, owner_pattern
from android_trainer import (
    activity, adb, app, args, audio, require, require_test_profile,
    shell, shot, tap, wait_for_input,
)


def observe_stop(name, xy):
    """Keep each snapshot, including any still-active sample at 0.8 seconds."""
    x, y = xy
    assert 0 < x < 720 and 0 < y < 1600
    owner = owner_pattern(app)
    # Android records its activity events in local wall time. Print the tap
    # bracket on the same clock. Measure snapshot intervals on the host.
    stamp = "date '+%m-%d %T:%3N'"
    times = shell(f"{stamp}; input tap {x} {y}; {stamp}")
    print(name, "tap interval on device", times.splitlines(), flush=True)
    origin = time.monotonic()
    first_off = None
    last_off = None
    for i, target in enumerate((0, .35, .8, 1.5, 2.5, 4, 7, 11)):
        time.sleep(max(0, target - (time.monotonic() - origin)))
        start = time.monotonic() - origin
        data = adb("exec-out", "dumpsys", "audio")
        end = time.monotonic() - origin
        snapshot = args.output / f"{name}-stop-{i}.txt"
        snapshot.write_bytes(data)
        lines = data.decode().splitlines()
        active = any(
            owner.search(line) and re.match(r"\s*session:.*source client=", line)
            for line in lines
        )
        check(snapshot, active, app)
        events = [line.split(" src:")[0] for line in lines if " rec " in line and owner.search(line)]
        print(name, f"query {start:.3f}–{end:.3f}s", "active", active, events[-2:], flush=True)
        if active:
            assert first_off is None, "Input reopened after stop"
        else:
            if first_off is None:
                first_off = end
            last_off = end
        if i >= 4 and first_off is not None and last_off - first_off >= 1:
            break
    if first_off is None:
        raise AssertionError("Input still present at the last sample")
    require("마이크 모니터링", seconds=10)
    audio(name + "-released", False)
    print(name, f"First inactive result by {first_off:.3f}s. No new input.", flush=True)


def monitor():
    shell("am", "force-stop", app)
    shell("am", "start", "-W", "-n", activity)
    for i in range(3):
        name = f"monitor-{i + 1}"
        point = require("마이크 모니터링", stable=True)["마이크 모니터링"]
        audio(name + "-before", False)
        tap(point)
        wait_for_input(name + "-active", limit=7)
        stop = require("모니터 중지", stable=True)["모니터 중지"]
        audio(name + "-last", True)
        observe_stop(name, stop)
    print("Three independent Android monitor starts and stops OK")


if __name__ == "__main__":
    require_test_profile()
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        monitor()
    except (Exception, SystemExit):
        shot("error")
        raise
