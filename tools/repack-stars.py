"""Repackage the pinned bilingual checkpoint locally, preserving tensor data."""

import hashlib
import json
import sys
import tempfile
from pathlib import Path

import torch

if __name__ == "__main__":
    spec = json.loads(Path(__file__).with_name("desktop-packs.json").read_text())[
        "stars"
    ]
    root = Path(sys.argv[1]).resolve()
    ((name, digest),) = spec["files"].items()
    source = root / "weights" / spec["folder"] / name
    output = root / "resources/stars-300000.zip.ckpt"
    output.parent.mkdir(exist_ok=True)
    with source.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError("STARS checksum mismatch")
        f.seek(0)
        data = torch.load(f, map_location="cpu", weights_only=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        path = Path(tmp) / output.name
        torch.save(data, path)
        result = torch.load(path, map_location="cpu", weights_only=True)
        torch.testing.assert_close(
            data["state_dict"], result["state_dict"], rtol=0, atol=0
        )
        path.replace(output)
    print("Verified STARS tensor round trip", len(data["state_dict"]))
