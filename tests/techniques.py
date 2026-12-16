"""Measure simultaneous technique labels in local audio using the dev server."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument(
        "--target",
        required=True,
        action="append",
        choices=("클린", "언클린", "트왱", "브레시", "벨팅", "비브라토"),
    )
    motion = parser.add_mutually_exclusive_group()
    motion.add_argument(
        "--modulate", action="store_true", help="Add 5.5 Hz pitch modulation and require vibrato"
    )
    motion.add_argument(
        "--sweep", action="store_true", help="Sweep pitch modulation from 4.5 to 6.5 Hz"
    )
    parser.add_argument("--port", type=int, default=1420)
    args = parser.parse_args()
    if (args.modulate or args.sweep) and "비브라토" not in args.target:
        args.target.append("비브라토")
    server = f"http://127.0.0.1:{args.port}"
    fixtures = {}
    for i, path in enumerate(args.files):
        if not path.is_file() or path.suffix.lower() not in (".wav", ".mp3"):
            parser.error(f"Expected a local WAV or MP3, got {path}")
        fixtures[f"{server}/fixtures/{i}{path.suffix}"] = path.resolve()

    def serve(route):
        url = route.request.url
        if url in fixtures:
            route.fulfill(path=fixtures[url])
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
        page = browser.new_page(service_workers="block")
        page.route("**/*", serve)
        page.goto(server + "/")
        results = []
        for url, path in fixtures.items():
            row = page.evaluate(
                program, dict(url=url, targets=args.target, modulate=args.modulate, sweep=args.sweep)
            )
            results.append(row)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            info = dict(file=path.name, sha256=digest, **row)
            print(json.dumps(info, ensure_ascii=False), flush=True)
        keys = ("frames", "hits", "detected", "overlap", "dropped")
        total = {k: sum(r[k] for r in results) for k in keys}
        summary = dict(
            files=len(results), targets=args.target, modulate=args.modulate, sweep=args.sweep,
            browser=browser.version, **total
        )
        print(json.dumps(summary, ensure_ascii=False))
        browser.close()


if __name__ == "__main__":
    main()
