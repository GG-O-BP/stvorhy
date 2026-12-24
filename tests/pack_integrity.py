"""Exercise the optional model installer entirely in a disposable offline directory."""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as tmp:
    base = Path(tmp)
    script = base / "engine-packs.py"
    shutil.copyfile("tools/engine-packs.py", script)
    manifest = {"game": {"files": {}}}
    cache = base / "cache/game"
    cache.mkdir(parents=True)
    for name in ["encoder.onnx", "estimator.onnx"]:
        data = name.encode()
        (cache / name).write_bytes(data)
        manifest["game"]["files"][name] = hashlib.sha256(data).hexdigest()
    script.with_suffix(".json").write_text(json.dumps(manifest))

    def run(*flags, success=True):
        result = subprocess.run(
            [sys.executable, script, "game", "--from-dir", "cache", *flags],
            cwd=base,
            check=False,
            capture_output=True,
            text=True,
        )
        assert (result.returncode == 0) == success, result.stderr
        return result.stderr

    run("--verify")
    assert not (base / "public").exists()
    assert "--noncommercial" in run(success=False)
    run("--noncommercial")
    dest = base / "public/runtime/engines/game"
    (cache / "estimator.onnx").write_bytes(b"bad")
    for action in ["--verify", "--noncommercial"]:
        assert "Hash mismatch" in run(action, success=False)
        for file in dest.iterdir():
            assert file.read_bytes() == file.name.encode()
    print("Read-only pack verification, license gate and rejected update OK")
