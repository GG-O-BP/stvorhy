"""Check current Android audio routing from API 35/36 dumpsys audio snapshots."""

import re
import sys
from pathlib import Path


def owner_pattern(package):
    # The regular and JP trial builds can be installed at the same time.
    return re.compile(r"(?<![\w.])" + re.escape(package) + r"(?![\w.])")


def check(path, recording, package="com.ggobp.stvorhy"):
    # Ignore the historical log. It can still contain route changes made by an
    # earlier APK and rec start / stop events for already released sessions.
    state = Path(path).read_text()
    if "Actual mode = MODE_NORMAL" not in state:
        raise SystemExit(f"{path}: expected normal audio mode")
    if "Applied Preferred communication device: null" not in state:
        raise SystemExit(f"{path}: a communication output is still selected")
    owner = owner_pattern(package)
    app = [line for line in state.splitlines() if owner.search(line)]
    if any("CommunicationRouteClient:" in line for line in app):
        raise SystemExit(f"{path}: Stvorhy holds a communication route")
    inputs = [line for line in app if re.match(r"\s*session:.*source client=", line)]
    if recording:
        if len(inputs) != 1 or not re.search(
            r"source client=(UNPROCESSED|VOICE_RECOGNITION),", inputs[0]
        ):
            raise SystemExit(f"{path}: expected one local recording session")
    elif inputs:
        raise SystemExit(f"{path}: recording session still present")
    print(f"{path}: normal media route, {len(inputs)} active Stvorhy input(s)")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit("Usage: python tests/android_audio.py DURING AFTER [LATER ...]")
    for i, path in enumerate(sys.argv[1:]):
        check(path, i == 0)
