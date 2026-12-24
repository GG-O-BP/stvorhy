"""Build and run the optional local MRT3 accompaniment engine. Network only with --install."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REVISION = "de64e40bc27fc58597f2f2f85342e2ccd338dd73"
BASE = "https://huggingface.co/thepatch/Magenta-RealTime-3-GGUF/resolve/c9924b9df4d30ead750c178499b590736fa69891/"
FILES = {
    "codec": ("spectrostream-mrt3-F32.gguf", "0b50429710294f3340f9e97c4322e1a750d3dc779fc15ecf0154227fe85aa088"),
    "q4": ("magenta-realtime-3-base-Q4_K_M.gguf", "9763ff83cb0dc56fe204fa95ffa0cc9207cb6edff71490ac45d664abb52a32c0"),
    "q8": ("magenta-realtime-3-base-Q8_0.gguf", "b55b57cba8b8302d884b2038a3badef439814e2689782977eb274ba08d9c7c2b"),
}


def verify(path, expected):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError(f"SHA-256 mismatch: {path}")


def install(path, expected):
    if not path.exists():
        print("Downloading", path.name, flush=True)
        with tempfile.TemporaryDirectory(dir=path.parent) as temp:
            file = Path(temp) / path.name
            urllib.request.urlretrieve(BASE + path.name, file)
            verify(file, expected)
            file.replace(path)
    else:
        verify(path, expected)


def build_engine(src, build, backend):
    def git(*args):
        subprocess.run(["git", "-C", src, *args], check=True)

    if not (src / ".git").exists():
        git("init")
        git("remote", "add", "origin", "https://github.com/betweentwomidnights/mrt.cpp.git")
    git("fetch", "--depth=1", "origin", REVISION)
    git("checkout", "--detach", REVISION)
    git("submodule", "update", "--init", "--depth=1", "ggml")
    flags = [] if backend == "cpu" else [f"-DMRT_{backend.upper()}=ON"]
    subprocess.run(["cmake", "-S", ROOT / "tools/mrt", "-B", build,
                    "-DCMAKE_BUILD_TYPE=Release", f"-DMRT_SOURCE={src}", *flags], check=True)
    subprocess.run(["cmake", "--build", build, "--config", "Release", "--target", "stvorhy-mrt", "-j4"], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", required=True, choices=["cuda", "vulkan", "metal", "cpu"])
    parser.add_argument("--install", nargs="+", choices=["q4", "q8"], help="Build and install selected weights")
    parser.add_argument("--root", type=Path, default=ROOT / ".dev/mrt3")
    args = parser.parse_args()
    root = args.root.resolve()
    src, build, weights = root / "mrt.cpp", root / args.backend, root / "weights"
    if args.install:
        src.mkdir(parents=True, exist_ok=True)
        weights.mkdir(exist_ok=True)
        build_engine(src, build, args.backend)
        for key in ["codec", *args.install]:
            name, digest = FILES[key]
            install(weights / name, digest)
    binary = build / ("Release/stvorhy-mrt.exe" if os.name == "nt" else "stvorhy-mrt")
    if not binary.is_file():
        parser.error("Build the local runtime first with --install q4 and/or q8")
    for key, (name, digest) in FILES.items():
        if args.install and (key == "codec" or key in args.install):
            continue
        if key == "codec" or (weights / name).exists():
            verify(weights / name, digest)
    os.chdir(weights)
    os.execv(binary, [str(binary), args.backend])


if __name__ == "__main__":
    main()
