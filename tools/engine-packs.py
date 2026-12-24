"""Install verified offline ONNX models for a local build. Never send audio."""

import argparse
import hashlib
import json
import shutil
import tempfile
import urllib.request
import zipfile
from pathlib import Path

packs = json.loads(Path(__file__).with_suffix(".json").read_text())
restricted = {"nano-light", "nano-pro", "game", "zipa-ns", "songformer"}
cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument("packs", nargs="+", choices=list(packs))
cli.add_argument(
    "--noncommercial",
    action="store_true",
    help="Install only for permitted non-commercial use",
)
cli.add_argument(
    "--from-dir",
    type=Path,
    help="Offline cache of the original files, grouped by model",
)
cli.add_argument(
    "--verify",
    action="store_true",
    help="Verify an offline --from-dir cache or current installation without writing or downloading",
)
args = cli.parse_args()
if restricted.intersection(args.packs) and not args.noncommercial and not args.verify:
    cli.error("Non-commercial weights require --noncommercial. See MODELS.md.")
root = Path("public/runtime/engines")


def verify(path: Path, expected: str):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError("Hash mismatch: " + str(path))


if not args.verify:
    root.mkdir(exist_ok=True, parents=True)
for name in args.packs:
    pack = packs[name]
    if args.verify:
        for file, sha in pack["files"].items():
            verify((args.from_dir or root) / name / file, sha)
        print("Verified", name)
        continue
    with tempfile.TemporaryDirectory(dir=root.parent) as temp:
        dest = Path(temp)
        if name == "game" and not args.from_dir:
            archive = dest / "game.zip"
            urllib.request.urlretrieve(pack["url"], archive)
            with zipfile.ZipFile(archive) as z:
                for file in pack["files"]:
                    member = z.getinfo("GAME-1.0.3-small-onnx/" + file)
                    if member.file_size > 25000000:
                        raise ValueError(file)
                    (dest / file).write_bytes(z.read(member))
            archive.unlink()
        for file, sha in pack["files"].items():
            if args.from_dir:
                shutil.copyfile(args.from_dir / name / file, dest / file)
            elif name != "game":
                urllib.request.urlretrieve(pack["url"] + file, dest / file)
            verify(dest / file, sha)
        (root / name).mkdir(exist_ok=True)
        for file in pack["files"]:
            (dest / file).replace(root / name / file)
        print("Installed", name)
