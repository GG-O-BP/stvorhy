"""A slow recorder dropped the last syllable. Recover the original clock and finish the final caption."""
from pathlib import Path
import os
import shutil
import tempfile

from playwright.sync_api import sync_playwright
from movie_aspects import run


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        out = Path(os.getenv("STVORHY_SHOTS", tmp))
        out.mkdir(exist_ok=True, parents=True)
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--mute-audio"],
        )
        run(browser, out, recovery=True)
        browser.close()
