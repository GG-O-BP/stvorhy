"""Run with .venv-test/bin/python from the project root. No app build required."""

import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

import review


class ProposalReview(unittest.TestCase):
    def test_default_tasks_cover_distinct_workflows_without_lyrics(self):
        tasks = [review.scene(name) for name in review.DEFAULT_STATES]
        self.assertTrue(all(not task.get("cues") for task in tasks))
        self.assertTrue(any(task.get("recording") and "points" not in task for task in tasks))
        self.assertTrue(any(task.get("tracks") for task in tasks))
        self.assertTrue(any(task.get("takes") and task.get("notes") for task in tasks))
        self.assertTrue(any(any(p[3] is not None for p in t.get("points", [])) for t in tasks))
        self.assertTrue(any("time" not in task for task in tasks))

    def test_live_preview_never_predicts_the_singer(self):
        live = review.scene("sing")
        self.assertTrue(any(v is not None for _, _, v, _ in live["points"]))
        self.assertTrue(any(t > live["time"] and g for t, g, _, _ in live["points"]))
        for t, _, voice, previous in live["points"]:
            self.assertIsNone(previous)
            if t > live["time"]:
                self.assertIsNone(voice)

    def test_state_names_are_safe_and_distinct(self):
        with tempfile.TemporaryDirectory() as tmp:
            files = [Path(tmp) / name for name in ("a.html", "b.html")]
            for file in files:
                file.touch()
            args = ["--ideas", *map(str, files), "--states"]
            self.assertEqual(review.arguments(args + ["launcher"]).states, ["launcher"])
            for names in [["../a"], ["a/b"], ["a", "a"]]:
                with self.subTest(names=names), self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                    review.arguments(args + names)

    def test_only_selected_inputs_reach_the_prototype(self):
        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
            root = Path(tmp)
            prototype = root / "concept.html"
            prototype.write_text("""<!doctype html>
                <meta name="viewport" content="width=device-width">
                <script>
                    const state = new URLSearchParams(location.search).get("state")
                    if (window.scene.id !== state) throw Error("stale scenario")
                    if (state === 'sing') {
                        if (!window.phrase?.points.length) throw Error("missing timeline")
                    } else if (window.phrase || Object.keys(window.scene).length !== 1) {
                        throw Error("injected audio data into a brand study")
                    }
                </script><button>Example</button>""")
            chosen = ("header", "sing", "launcher")
            browser = pw.chromium.launch(
                executable_path=shutil.which("google-chrome") or shutil.which("chromium")
            )
            try:
                review.render(browser, (390, 844), root, prototype=prototype, states=chosen)
            finally:
                browser.close()
            report = json.loads((root / "390x844/report.json").read_text())
            self.assertEqual(report["errors"], [])
            self.assertEqual(tuple(report["states"]), chosen)
            self.assertEqual(report["review"], [])


if __name__ == "__main__":
    unittest.main()
