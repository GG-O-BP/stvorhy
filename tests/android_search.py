"""Offline tool finder on the same disposable test profile as android_trainer."""
import re
import time

from android_trainer import activity, app, args, audio, focused_ui, require, require_test_profile, shell, shot, tap


def search(term):
    # Start with a fresh view. Keep existing practice data and permissions.
    shell("am", "force-stop", app)
    shell("am", "start", "-W", "-n", activity)
    label = "도구 찾기"
    tap(require(label, stable=True)[label])
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        tree = focused_ui()
        if tree is None:
            time.sleep(0.25)
            continue
        fields = [n for n in tree.iter("node") if n.get("package") == app and
                  n.get("class") == "android.widget.EditText" and n.get("enabled") == "true"]
        if len(fields) == 1:
            x, y, right, bottom = map(int, re.findall(r"-?\d+", fields[0].get("bounds")))
            if x < right and y < bottom:
                tap(((x + right) // 2, (y + bottom) // 2))
                shell("input", "text", term.replace(" ", "%s"))
                return
    raise AssertionError("Search field missing")


def verify():
    search("record now")
    go = "녹음 버튼으로 이동"
    jump = require(go, stable=True)
    shot("record-link")
    audio("before-jump", False)
    tap(jump[go])
    require("도구 찾기", "레슨 기록", "곡 보관함", "녹음 시작", stable=True)
    shot("focused")
    audio("after-jump", False)
    search("motto")
    first = require("スキスキ星人", stable=True)
    shot("excerpt")
    tap(first["スキスキ星人"])
    require("건반 듣기", "이 소절로 시작", stable=True)
    shot("preview")
    audio("after-search", False)
    print("Android N123 record shortcut, sound fragment, JP preview with no active mic OK", flush=True)


if __name__ == "__main__":
    require_test_profile(microphone=False)
    if "ko-KR" not in shell("cmd", "locale", "get-app-locales", app):
        raise SystemExit("Set the disposable test app language to Korean")
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        verify()
    except (Exception, SystemExit):
        shot("error")
        raise
