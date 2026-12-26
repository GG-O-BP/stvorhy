"""Isolated local evaluation of vocal F0 on annotated MIR-1K. Dev server required."""

import json
import os
import shutil
import sys
from pathlib import Path

from native_separation import native_separation
from playwright.sync_api import sync_playwright

folder = Path(sys.argv[1])
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    p = browser.new_page(service_workers="block")
    p.route(
        "**/fixtures/*",
        lambda route: route.fulfill(path=folder / Path(route.request.url).name),
    )
    p.route(
        "**/benchmark-host",
        lambda r: r.fulfill(content_type="text/html", body='<html lang="ko"></html>'),
    )
    native_separation(p)
    p.goto(
        os.getenv("STVORHY_URL", "http://127.0.0.1:1420").rstrip("/")
        + "/benchmark-host"
    )
    measure_separation = "--rmvpe" in sys.argv[2:]
    analyze = Path(__file__).with_suffix(".js").read_text().lstrip(";")
    previous = os.getenv("STVORHY_PREVIOUS")
    data = (
        [
            entry
            for row in Path(previous).read_text().splitlines()
            if "name" in (entry := json.loads(row))
        ]
        if previous
        else []
    )
    completed = {d["name"] for d in data}
    for row in data:
        print(json.dumps(row), flush=True)
    for path in sorted(folder.glob("*.pv")):
        if path.stem in completed or not path.with_suffix(".wav").is_file():
            continue
        result = p.evaluate(analyze, [path.stem, measure_separation])
        data.append(result)
        print(json.dumps(result), flush=True)
    if not data:
        raise ValueError("No annotated MIR-1K pairs found")
    total = {}
    for mode in ["separated"] if measure_separation else ["solo", "mix"]:
        total[mode] = {}
        for algo in data[0][mode]:
            counts = {
                key: sum(row[mode][algo][key] for row in data)
                for key in ("hit", "voiced", "n", "octaves", "false", "ms")
            }
            total[mode][algo] = {
                "f1_50": round(
                    200 * counts["hit"] / (counts["voiced"] + counts["n"]), 2
                ),
                "recall_50": round(100 * counts["hit"] / counts["voiced"], 2),
                "octaves": counts["octaves"],
                "false": counts["false"],
                "elapsed_ms": round(counts["ms"]),
                "voiced": counts["voiced"],
            }
    print(
        json.dumps(
            {
                "total": total,
                "duration": sum(row["seconds"] for row in data),
                "clips": len(data),
            }
        )
    )
    browser.close()
