"""Offline Light + microphone regression on the disposable Korean Android test AVD.

Install the signed test build and cache NanoMaestro RT Light first. Do not
route host microphone audio to the emulator. Leave the two takes for inspection.
"""
import csv
import time

from android_trainer import (
    activity, app, args, audio, require, require_test_profile, shell, shot, tap,
    wait_for_input,
)


def click(label):
    tap(require(label)[label])


def sample():
    # Test profile runs just one WebView. Do not sum RSS of the two
    # processes, which can include shared mappings.
    rows = shell("ps", "-A", "-o", "PID,RSS,NAME").splitlines()[1:]
    processes = {name: (int(pid), int(rss)) for pid, rss, name in
                 (row.split(maxsplit=2) for row in rows if len(row.split()) >= 3)
                 if name == app or "webview:sandboxed_process" in name}
    renderers = [p for k, p in processes.items() if k != app]
    assert app in processes and len(renderers) == 1, processes
    return (*processes[app], *renderers[0])


def run():
    shell("am", "force-stop", app)
    shell("am", "start", "-W", "-n", activity)
    click("실시간 반주")
    # A new free-practice session selects Light. The install flow must
    # already have finished before this isolated, offline test starts.
    record = require("반주와 녹음", stable=True)["반주와 녹음"]
    shot("before")
    original = sample()
    peak = 0
    with (args.output / "processes.csv").open("w") as out:
        table = csv.writer(out)
        table.writerow(["seconds", "app_pid", "app_rss_kib", "webview_pid", "webview_rss_kib"])
        table.writerow(["before", *original])
        tap(record)
        start = time.monotonic()
        for i in range(45):
            row = sample()
            assert row[::2] == original[::2], row
            table.writerow([round(time.monotonic() - start, 2), *row])
            out.flush()
            peak = max(peak, row[3])
            if i in (5, 20, 40):
                shot("capture-" + str(i))
            time.sleep(.35)
        audio("active", True)
        click("녹음 중지")
        time.sleep(2)
        audio("released", False)
        shot("saved")
        table.writerow(["after", *sample()])
        # Retry immediately, then stop during startup. No stale worker
        # or audio input may survive cancellation.
        click("실시간 반주")
        click("반주와 녹음")
        wait_for_input("retry", limit=8)
        click("녹음 중지")
        time.sleep(2)
        audio("released-again", False)
        final = sample()
        table.writerow(["retry", *final])
        assert final[::2] == original[::2], final
        shot("retry")
        print("Light and mic, stable processes, two releases. Peak sampled WebView RSS MiB", round(peak / 1024, 1))


if __name__ == "__main__":
    require_test_profile()
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        run()
    except (Exception, SystemExit):
        shot("error")
        raise
