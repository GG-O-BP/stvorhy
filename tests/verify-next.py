"""Run the local JP/N001–N144 browser checks with independent temporary profiles."""
from argparse import ArgumentParser
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ALSO = ["japanese", "practice_tools", "tool_flows", "exchange", "follow_wait", "input_timing", "note_review"]
SCRIPTS = ALSO + sorted(p.stem for p in HERE.glob("next_*.py") if p.stem != "next_driver")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("names", nargs="*", help="Optional script names without the .py extension")
    parser.add_argument("--list", action="store_true", help="Show the default suite without running it")
    parser.add_argument("--out", type=Path, help="New folder for logs, screenshots and results.json")
    parser.add_argument("--timeout", type=int, default=1200, help="Maximum seconds per script")
    args = parser.parse_args()
    if args.list:
        print(*SCRIPTS, sep="\n")
        return 0
    if set(args.names) - set(SCRIPTS) or args.timeout < 1:
        parser.error("Choose names from --list and a positive --timeout.")
    names = list(dict.fromkeys(args.names or SCRIPTS))
    now = datetime.now(timezone.utc)
    out = (args.out or ROOT / ".dev" / "verify-next" / now.strftime("%Y%m%d-%H%M%S-%f")).resolve()
    out.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, PYTHONUNBUFFERED="1")
    env.setdefault("STVORHY_URL", "http://127.0.0.1:1421")
    ffmpeg = shutil.which(env.get("FFMPEG") or "ffmpeg")
    if ffmpeg:
        env["FFMPEG"] = str(Path(ffmpeg).resolve())
    if env.get("STVORHY_DEMUCS"):
        env["STVORHY_DEMUCS"] = str(Path(env["STVORHY_DEMUCS"]).resolve())
    elif "next_soundstage" in names:
        print("Optional HT-Demucs model omitted. The bundled split and invalid model path still run.")
    if not ffmpeg and {"next_clips", "next_minilesson"} & set(names):
        print("No FFmpeg. Extra multi-track and video-file fixtures will be omitted.")
    status = {
        "startUTC": now.isoformat(),
        "scripts": names,
        "cases": env.get("STVORHY_CASES", "1-144"),
        "backupMB": int(env.get("STVORHY_TEST_MB", "700")),
        "ffmpeg": bool(ffmpeg),
        "demucs": bool(env.get("STVORHY_DEMUCS")),
        "results": [],
    }
    print("Output", out, flush=True)
    failed = []
    for i, name in enumerate(names, 1):
        start = time.monotonic()
        shots = out / name
        shots.mkdir()
        log = out / (name + ".log")
        print(f"[{i}/{len(names)}] {name}", flush=True)
        with log.open("w", encoding="utf-8") as fd:
            try:
                result = subprocess.run(
                    [sys.executable, HERE / (name + ".py")],
                    cwd=ROOT,
                    env=dict(env, STVORHY_SHOTS=str(shots)),
                    stdout=fd,
                    stderr=subprocess.STDOUT,
                    timeout=args.timeout,
                )
                code = result.returncode
            except subprocess.TimeoutExpired:
                code = 124
                print("Timed out", file=fd)
        seconds = round(time.monotonic() - start, 2)
        if code:
            failed.append(name)
            print(log.read_text(encoding="utf-8", errors="replace")[-1600:], flush=True)
        status["results"].append({"name": name, "exit": code, "seconds": seconds})
        (out / "results.json").write_text(json.dumps(status, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
        print("FAIL" if code else "PASS", name, seconds, flush=True)
    print(f"{len(names)-len(failed)}/{len(names)} passed", *failed)
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
