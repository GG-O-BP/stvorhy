"""Build two minimal test archives without reading the developer's documents."""
from pathlib import Path
from subprocess import run
import json
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

script = Path(__file__).resolve().parents[1] / "tools/package.py"
included = {
    "docs/next-tools.ko.md", "docs/next-verification.ko.md",
    "docs/guide.md", "docs/guide.ko.md", "docs/guide.ja.md", "docs/song-file.ko.md",
    "docs/practice-tools.ko.md", "docs/tract-research.ko.md",
    "docs/character-voice.ko.md", "docs/character-focus.ko.md", "docs/live-performance-20261224.ko.md",
    "docs/coach/graphs/graph.png", "docs/showcase/example.mp4",
    "docs/quality/control.svg", "docs/practice/jp-steps/again.png",
    "docs/engine-followup-20261223.md", "docs/verified-20261223.csv",
    "docs/followup-performance-20261223.csv", "docs/followup-inference-20261223.csv",
    "tools/stage-watch.mjs", "tools/fission.py", "tools/install-engines.py", "tools/desktop-packs.json", "tools/tract.py", "LICENSE",
}
source_only = {"tests/AndroidOrt.java", "tests/android_ort.py"}
private = {
    "docs/voice.wav", "docs/reference-audit.md", "docs/vocal-benchmark.md", "tests/audit_references.py", "docs/memo.md", "docs/class/video.mp4", "docs/profile/scan.png",
    "docs/practice/lesson.wav", "docs/practice/example.png",
    "docs/practice/jp-steps/guest-lesson.png", "docs/coach/students.csv", "docs/file.txt",
    "docs/guide.png/hidden.txt", "docs/quality/diagram.svg/private.txt",
    "src-tauri/test.p12", "tests/.env.local", "src/user.key", "public/runtime/model.bin",
    ".dev/tract/install/weights/tract/tt2.pt",
    "src-tauri/weights/neri/neri.bin", "dist/separation/neri.0.bin",
}

with TemporaryDirectory() as workspace:
    root = Path(workspace)
    for name in included | source_only | private:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(name)
    (root / "docs/expert.png").symlink_to("profile/scan.png")
    (root / "docs/coach/alias.png").symlink_to("../profile/scan.png")
    run([sys.executable, str(script)], cwd=root, check=True)
    for kind in ("Web", "Source"):
        with ZipFile(root / "release" / f"Stvorhy-{kind}.zip") as z:
            assert z.testzip() is None
            actual = {s.removeprefix("Stvorhy/") for s in z.namelist()}
            expected = included | source_only if kind == "Source" else included
            assert actual == expected, actual ^ expected
            for item in z.namelist():
                assert z.read(item).decode() == item.removeprefix("Stvorhy/")
            print(kind, "only listed guides and images, no private material OK")

    # HTML is opt-in: an unrelated file or a link must not be swept in.
    guide = root / "guide.html"
    template = script.with_name("training-guide.html").read_text(encoding="utf-8")
    parts = {k: [] for k in "walkthrough topics songs scenarios tools start verify".split()}
    def write_guide(path, **extra):
        data = json.dumps({**parts, "tests": 2, **extra})
        path.write_text(template.replace('"__GUIDE_JSON__"', data), encoding="utf-8")
    write_guide(guide)
    write_guide(root / "extra.html", unrelated=["unpublished"])
    write_guide(root / "unsafe.html", start=["</script>"])
    (root / "foreign.html").write_text('<script type="application/json" id="data">{}</script>')
    (root / "docs/private.html").write_text("local only")
    (root / "link.html").symlink_to("guide.html")
    for name in ("docs/private.html", "link.html", "docs/memo.md", "extra.html", "unsafe.html", "foreign.html"):
        result = run(
            [sys.executable, str(script), "--training-guide", name, "--output", "bad"],
            cwd=root, capture_output=True,
        )
        assert result.returncode and not (root / "bad").exists()
    run(
        [sys.executable, str(script), "--training-guide", "guide.html", "--output", "with-guide"],
        cwd=root, check=True,
    )
    for kind in ("Web", "Source"):
        with ZipFile(root / "with-guide" / f"Stvorhy-{kind}.zip") as z:
            safe_name = "일본어-가창-안내서.html"
            assert z.read("Stvorhy/" + safe_name) == guide.read_bytes()
            expected = included | source_only if kind == "Source" else included
            assert {s.removeprefix("Stvorhy/") for s in z.namelist()} == expected | {safe_name}
            print(kind, "explicit offline guide only OK")

    # Web contains the built assets and the offline guide. Source keeps
    # relative links to developer files so an unpacked tree stays editable.
    prose = (
        "[사용](guide.ko.md) [고지](../public/NOTICE.txt#terms) "
        "[입력](../src/main.tsx) [check.py](../tests/check.py) "
        "[회원](https://example.org/tests/check.py) [위](#앞으로)"
    )
    (root / "docs/next-tools.ko.md").write_text(prose)
    languages = {
        "md": ("Tests", "Offline tutorial in Korean"),
        "ko.md": ("테스트", "오프라인 사용 안내서"),
        "ja.md": ("テスト", "オフラインガイド（韓国語）"),
    }
    for suffix, (title, _) in languages.items():
        (root / f"README.{suffix}").write_text(f"[{title}](tests/README.md)")
        (root / f"docs/guide.{suffix}").write_text(f"[{title}](../tests/README.md)")
    (root / "dist").mkdir(exist_ok=True)
    (root / "dist/NOTICE.txt").write_text("terms")
    run(
        [sys.executable, str(script), "--training-guide", "guide.html", "--output", "links"],
        cwd=root, check=True,
    )
    with ZipFile(root / "links/Stvorhy-Web.zip") as z:
        page = z.read("Stvorhy/docs/next-tools.ko.md").decode()
        assert "../일본어-가창-안내서.html" in page and "Stvorhy-Source.zip" in page
        assert "[고지](../dist/NOTICE.txt#terms)" in page
        assert "[사용](guide.ko.md)" in page and "[위](#앞으로)" in page
        assert "[회원](https://example.org/tests/check.py)" in page
        assert "입력 `src/main.tsx` `tests/check.py`" in page
        for suffix, (_, label) in languages.items():
            assert f"[{label}]({safe_name})" in z.read(f"Stvorhy/README.{suffix}").decode()
            assert f"[{label}](../{safe_name})" in z.read(f"Stvorhy/docs/guide.{suffix}").decode()
    with ZipFile(root / "links/Stvorhy-Source.zip") as z:
        assert z.read("Stvorhy/docs/next-tools.ko.md").decode() == prose
        for suffix in languages:
            for name in (f"README.{suffix}", f"docs/guide.{suffix}"):
                assert z.read(f"Stvorhy/{name}") == (root / name).read_bytes()
    print("Working Web links, relocated notices, editable Source OK")
