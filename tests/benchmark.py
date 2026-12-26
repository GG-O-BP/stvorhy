"""Run in dev mode with flat, matching MIR-1K .pv and .wav files in argv[1]."""

from native_separation import native_separation
from playwright.sync_api import sync_playwright
from pathlib import Path
import json, sys, shutil, statistics

folder = Path(sys.argv[1])
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        headless=True,
        args=["--disable-gpu"],
    )
    p = b.new_page()
    p.route(
        "**/fixtures/*",
        lambda route: route.fulfill(path=folder / Path(route.request.url).name),
    )
    native_separation(p)
    p.goto("http://127.0.0.1:1420/")
    results = []
    for path in sorted(folder.glob("*.pv")):
        d = p.evaluate(
            Path(__file__).with_suffix(".js").read_text().lstrip(";"), path.stem
        )
        print(json.dumps(dict(name=path.stem, **d)), flush=True)
        results.append(d)
    b.close()
    for key in ("quick", "solo", "split"):
        print(
            key,
            {
                k: sum(i[key][k] for i in results)
                for k in ["voiced", "hit", "n", "wrong"]
            },
        )
    print(
        {
            k: statistics.mean(i[k] for i in results)
            for k in ["input", "vocal", "bed", "duration", "ms1", "ms2"]
        }
    )
