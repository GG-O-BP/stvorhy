"""Deny, then grant the test app permission on one explicitly named disposable AVD."""
import os
import re
import time

from android_trainer import activity, app, args, audio, focused_ui, require, require_test_profile, shell, shot, tap, wait_for_input


def answer(action):
    for _ in range(10):
        root = focused_ui()
        if root is None:
            time.sleep(0.3)
            continue
        nodes = [n for n in root.iter("node")
                 if n.get("package") in ("com.android.permissioncontroller",
                                         "com.google.android.permissioncontroller")]
        names = ("Stvorhy", "스토보리", "すとぼり")
        if not any(name in n.get("text", "") for n in nodes for name in names):
            time.sleep(0.3)
            continue
        for node in nodes:
            key = node.get("resource-id", "").split("/")[-1]
            if key == "permission_" + action + "_button":
                x, y, r, b = map(int, re.findall(r"\d+", node.get("bounds")))
                shot("prompt-" + action)
                tap(((x + r) // 2, (y + b) // 2))
                return
        time.sleep(0.3)
    raise AssertionError("Missing permission control " + action)


def verify():
    shell("am", "force-stop", app)
    permission = "android.permission.RECORD_AUDIO"
    shell("pm", "revoke", app, permission)
    shell("pm", "clear-permission-flags", app, permission, "user-set", "user-fixed")
    shell("am", "start", "-W", "-n", activity)
    tap(require("트레이닝")["트레이닝"])
    tap(require("일본어 가창 트레이너")["일본어 가창 트레이너"])
    tap(require("이 소절로 시작")["이 소절로 시작"])
    record = "소절 녹음"
    song = "スキスキ星人"
    first = require(record, song, stable=True)[record]
    shot("before")
    tap(first)
    answer("deny")
    again = require(record, song, "마이크를 허용하지 않아", stable=True)[record]
    shot("denied")
    audio("denied", False)
    assert first == again, (first, again)
    tap(again)
    answer("allow_foreground_only")
    wait_for_input("during")
    shot("recording")
    require("다시 부르기", song, "▶ 내 녹음", stable=True)
    audio("after", False)
    shot("review")
    print("Denied then granted, retained song, recorded and released OK")


if __name__ == "__main__":
    if not args.avd or os.getenv("STVORHY_RESET_TEST_MIC") != args.avd:
        raise SystemExit("Set STVORHY_RESET_TEST_MIC to the disposable AVD name")
    require_test_profile(microphone=False)
    if "ko-KR" not in shell("cmd", "locale", "get-app-locales", app):
        raise SystemExit("Set the test app language to Korean")
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        verify()
    except (Exception, SystemExit):
        shot("error")
        raise
