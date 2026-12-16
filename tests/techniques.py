"""Measure simultaneous technique labels in local audio using the dev server."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright


TECHNIQUES = ("클린", "언클린", "트왱", "브레시", "벨팅", "비브라토")


def differences(reference, row):
    actual = dict(
        active=row["frames"], both_cues=row["overlap"], belt_dropped=row["dropped"]
    )
    if reference["target"]:
        actual["hits"] = row["hits"]
    for name in (*TECHNIQUES, "트왱 벨팅", "트왱 벨팅 비브라토"):
        actual[name] = row["counts"].get(name, 0)
    return {k: [int(reference[k]), n] for k, n in actual.items() if int(reference[k]) != n}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    task = parser.add_mutually_exclusive_group(required=True)
    task.add_argument("--target", action="append", choices=TECHNIQUES)
    task.add_argument(
        "--check", action="store_true", help="Compare local files with docs/technique-results.csv by SHA-256"
    )
    transform = parser.add_mutually_exclusive_group()
    transform.add_argument(
        "--modulate", action="store_true", help="Add 5.5 Hz pitch modulation and require vibrato"
    )
    transform.add_argument(
        "--sweep", action="store_true", help="Sweep pitch modulation from 4.5 to 6.5 Hz"
    )
    transform.add_argument(
        "--resonance", action="store_true", help="Apply a 6 dB peaking EQ at 2.8 kHz with matched RMS"
    )
    parser.add_argument("--port", type=int, default=1420)
    args = parser.parse_args()
    references = {}
    condition = "original"
    if args.modulate:
        condition = "5.5Hz"
    elif args.sweep:
        condition = "sweep"
    elif args.resonance:
        condition = "resonance"
    if args.check:
        manifest = Path(__file__).resolve().parents[1] / "docs" / "technique-results.csv"
        with manifest.open(encoding="utf-8", newline="") as f:
            references = {r["sha256"]: r for r in csv.DictReader(f) if r["condition"] == condition}
    elif (args.modulate or args.sweep) and "비브라토" not in args.target:
        args.target.append("비브라토")
    server = f"http://127.0.0.1:{args.port}"
    fixtures = {}
    for i, path in enumerate(args.files):
        if not path.is_file() or path.suffix.lower() not in (".wav", ".mp3", ".mp4"):
            parser.error(f"Expected a local WAV, MP3 or MP4, got {path}")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if args.check and digest not in references:
            parser.error(f"No {condition} reference for {path.name} ({digest})")
        fixtures[f"{server}/fixtures/{i}{path.suffix}"] = (path.resolve(), digest)

    def serve(route):
        url = route.request.url
        if url in fixtures:
            route.fulfill(path=fixtures[url][0])
        elif url.startswith(server + "/"):
            route.continue_()
        else:
            route.abort()

    program = Path(__file__).with_suffix(".js").read_text(encoding="utf-8").lstrip(";")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--disable-gpu", "--disable-background-networking"],
        )
        page = browser.new_page(locale="ko-KR", service_workers="block")
        page.route("**/*", serve)
        page.goto(server + "/")
        results = []
        changed = 0
        for url, (path, digest) in fixtures.items():
            targets = references[digest]["target"].split() if args.check else args.target
            row = page.evaluate(
                program, dict(url=url, targets=targets, condition=condition)
            )
            results.append(row)
            info = dict(file=path.name, sha256=digest, **row)
            if args.check:
                info["targets"] = targets
                info["differences"] = differences(references[digest], row)
                changed += bool(info["differences"])
            print(json.dumps(info, ensure_ascii=False), flush=True)
        keys = ("frames", "hits", "detected", "overlap", "dropped")
        total = {k: sum(r[k] for r in results) for k in keys}
        summary = dict(
            files=len(results), targets=args.target, modulate=args.modulate, sweep=args.sweep,
            condition=condition, browser=browser.version, **total
        )
        if args.check:
            summary["changed"] = changed
        print(json.dumps(summary, ensure_ascii=False))
        browser.close()
        if changed:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
