"""Launch and resume the app on the offline, disposable Android test profile."""

import json
import re
import time

from android_trainer import activity, app, args, require_test_profile, shell, shot


def start(cold):
    command = ("-S", "-W") if cold else ("-W",)
    report = shell("am", "start", *command, "-n", activity)
    expected = "COLD" if cold else "HOT"
    if "Status: ok" not in report or f"LaunchState: {expected}" not in report:
        raise RuntimeError(report)
    return int(re.search(r"TotalTime:\s*(\d+)", report)[1])


def measure():
    require_test_profile(microphone=False)
    args.output.mkdir(parents=True, exist_ok=False)
    results = {
        "animator_scale": shell("settings", "get", "global", "animator_duration_scale"),
        "runs": [],
    }
    for _ in range(3):
        cold = start(True)
        time.sleep(9)
        memory = shell("dumpsys", "meminfo", app)
        pss = int(re.search(r"TOTAL PSS:\s*(\d+)", memory)[1])
        shell("input", "keyevent", "KEYCODE_HOME")
        time.sleep(1)
        hot = start(False)
        time.sleep(4)
        window = shell("dumpsys", "window")
        if not any(
            "mCurrentFocus=" in row and app in row for row in window.splitlines()
        ):
            raise RuntimeError("App did not regain focus")
        run = {"cold_ms": cold, "hot_ms": hot, "pss_kib": pss}
        results["runs"].append(run)
        print(run, flush=True)

    start(True)
    time.sleep(6)
    shell("dumpsys", "gfxinfo", app, "reset")
    time.sleep(22)
    frames = shell("dumpsys", "gfxinfo", app)
    (args.output / "frames.txt").write_text(frames, encoding="utf-8")
    shot("idle-1")
    time.sleep(3)
    shot("idle-2")
    for label in (
        "Total frames rendered",
        "Janky frames",
        "50th percentile",
        "95th percentile",
    ):
        value = re.search(rf"^{label}:\s*(\d+)", frames, re.MULTILINE)
        results[label] = int(value[1]) if value else None
    results["app_last_anr"] = app in shell("dumpsys", "activity", "lastanr")
    (args.output / "idle.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf-8"
    )
    print(results)
    if results["app_last_anr"]:
        raise RuntimeError("An app ANR is recorded on the test emulator")


if __name__ == "__main__":
    measure()
