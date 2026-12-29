"""Prepare private, non-commercial Tauri weights. Python 3.10+, standard library only."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import struct
import tempfile
from urllib.request import urlopen
import shutil

ROOT = Path(__file__).resolve().parents[1] / "src-tauri" / "weights"
URL = "https://github.com/cwuom/NeriPlayer/releases/download/vocal-separation-v4/nvs-p-v5-f16.gguf"
SOURCE_HASH = "e2894285c4dac46c714327d459d4bbaa4bd295bf8c517c4e1ec019ffc67d1091"
PACKED_HASH = "e059a8652c291a32d9cf7d8bbc7f97a504ef65eb1b50ad548ea5c9342a2b8634"


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        while block := f.read(1024 * 1024):
            h.update(block)
    return h.hexdigest()


def tensors(f):
    def number(size=8):
        return int.from_bytes(f.read(size), "little")

    def string():
        return f.read(number()).decode()

    if f.read(4) != b"GGUF" or number(4) != 3:
        raise ValueError("GGUF")
    count = number()
    for _ in range(number()):
        string()
        kind = number(4)
        if kind == 8:
            string()
        elif kind == 5:
            number(4)
        else:
            raise ValueError("Unexpected metadata")
    index = []
    for _ in range(count):
        name = string()
        shape = [number() for _ in range(number(4))]
        kind, offset = number(4), number()
        index.append((name, shape, kind, offset))
    base = (f.tell() + 31) // 32 * 32
    for name, shape, kind, offset in index:
        f.seek(base + offset)
        count = math.prod(shape)
        data = f.read(count * {0: 4, 1: 2, 26: 4}[kind])
        if kind == 26:
            data = struct.pack(f"<{count}f", *struct.unpack(f"<{count}i", data))
        yield name, shape[0], kind == 1, data


def prepare(cache):
    name = "neri"
    out = ROOT / name / (name + ".bin")
    if out.exists() and digest(out) == PACKED_HASH:
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        raw = (cache or Path(tmp)) / URL.split("/")[-1]
        if not raw.is_file():
            raw = Path(tmp) / "original"
            print("Downloading non-commercial weights", name, flush=True)
            with urlopen(URL, timeout=120) as response, raw.open("wb") as sink:
                shutil.copyfileobj(response, sink)
        if digest(raw) != SOURCE_HASH:
            raise ValueError("Unexpected source weights")
        # Contiguous original matrix bytes, with a compact directory at the end.
        packed = Path(tmp) / "packed"
        index = {}
        with raw.open("rb") as f, packed.open("wb") as target:
            for key, width, half, data in tensors(f):
                index[key] = [target.tell(), len(data), width, int(half)]
                target.write(data)
            info = json.dumps(index, separators=(",", ":")).encode()
            target.write(info)
            target.write(struct.pack("<I", len(info)))
        checksum = digest(packed)
        print(name, checksum, packed.stat().st_size)
        if checksum != PACKED_HASH:
            raise ValueError("Unexpected converted model")
        os.replace(packed, out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="Directory containing the original release files")
    prepare(parser.parse_args().cache)
