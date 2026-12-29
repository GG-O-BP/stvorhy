"""Install optional desktop models. No input recordings required."""

import argparse
import ctypes.util
import sys
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlretrieve

from fission import SOURCE, VOCAL_MODELS

here = Path(__file__).resolve().parent
packs = json.loads((here / "desktop-packs.json").read_text())
for name, (url, file, sha) in VOCAL_MODELS.items():
    packs[name] = {"folder": "fission", "url": url, "files": {file: sha}}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "root",
    type=Path,
    help="Private STVORHY_ENGINES directory outside public/ and dist/",
)
parser.add_argument("--fission-backend", default="auto",
                    choices=["auto", "cpu", "cu128", "rocm7.2", "xpu"])
parser.add_argument("names", choices=[*packs, "gt"], nargs="+")
parser.add_argument(
    "--verify",
    action="store_true",
    help="Check local weights only. No network or package changes.",
)
parser.add_argument(
    "--noncommercial",
    action="store_true",
    help="For permitted non-commercial research only",
)
parser.add_argument(
    "--local-research",
    action="store_true",
    help="STARS weights have no redistribution grant. Private evaluation only.",
)
args = parser.parse_args()
root = args.root.expanduser().resolve()
names = set(args.names)
if root.is_relative_to(here.parent / "public") or root.is_relative_to(
    here.parent / "dist"
):
    parser.error("Use a private directory")
if names & {"qwen", "qwen17"}:
    names.add("align")
if not args.verify:
    if names & {"md", "kara", "gt"} and not args.noncommercial:
        parser.error("Restricted models require --noncommercial")
    if "stars" in names and not args.local_research:
        parser.error(
            "Check STARS usage rights and use --local-research for private evaluation"
        )
    root.mkdir(exist_ok=True, parents=True)
    os.environ["NLTK_DATA"] = str(root / "nltk_data")


def run(*cmd):
    subprocess.run(cmd, check=True)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def install(path, url, sha=None):
    if path.is_file() and (not sha or digest(path) == sha):
        return
    if args.verify:
        raise ValueError(path)
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        target = Path(tmp) / "download"
        print("Downloading", path.name, flush=True)
        urlretrieve(url, target)
        if sha and digest(target) != sha:
            raise ValueError("SHA-256 mismatch " + str(path))
        target.replace(path)


def environment(name, requirements="", upstream=()):
    python = root / name / "bin/python"
    if not python.is_file():
        run("uv", "venv", "--python", "3.12", root / name)
    if not requirements:
        return python
    pip = ("uv", "pip", "install", "--python", python)
    run(
        *pip,
        "torch==2.16.0+cpu",
        "torchaudio==2.11.1+cpu",
        "--index-url",
        "https://download.pytorch.org/whl/cpu",
    )
    # The CPU index also carries older copies of these pure Python / Jinja
    # dependencies. Resolve them from PyPI after installing the CPU builds.
    run(
        *pip,
        "filelock==4.7.0",
        "markupsafe==3.0.4",
        "soxr==1.2.0",
        "soundfile",
        "setuptools<81",
        *requirements.split(),
    )
    if upstream:
        run(*pip, "--no-deps", *["git+https://github.com/" + repo for repo in upstream])
    return python


fission = {"fission-small", "fission-large", *VOCAL_MODELS}
if names.intersection(VOCAL_MODELS):
    names.add("fission-large")

if not args.verify and names & fission:
    py = root / "fission" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not py.is_file():
        run("uv", "venv", "--python", "3.12", root / "fission")
    build = args.fission_backend
    if build == "auto":
        if ctypes.util.find_library("cuda") or os.name == "nt" and ctypes.util.find_library("nvcuda"):
            build = "cu128"
        elif Path("/dev/kfd").exists():
            build = "rocm7.2"
        elif ctypes.util.find_library("ze_intel_gpu"):
            build = "xpu"
        else:
            build = "cpu"
    pip = ("uv", "pip", "install", "--python", py)
    if sys.platform == "darwin":
        run(*pip, "torch==2.11.0", "torchaudio==2.11.0", "numpy==2.5.5")
    else:
        run(*pip, "--index", f"https://download.pytorch.org/whl/{build}",
            f"torch==2.11.0+{build}", f"torchaudio==2.11.0+{build}", "numpy==2.5.5")
    run(*pip, "--no-deps", "stem-fission @ " + SOURCE)
    run(py, "-I", "-c", "from stem_fission import StemSeparator")

if not args.verify and names - fission:
    # A small standard-library interpreter is also used for discovery.
    environment("py")
    if names & {"sub", "md", "gt"}:
        source = []
        if "sub" in names:
            source.append(
                "ArchiMickey/SubRoformer@adb2424e99b00393602f365a22a3ed831fc276fe"
            )
        if "md" in names:
            source.append(
                "fosfrancesco/md_beat_this@ab0011254b12c5fcaa4ae157506e912ddf41b257"
            )
        environment(
            "py",
            "numpy==2.5.5 scipy==1.18.1 einops einops-exts rotary-embedding-torch safetensors ml-collections omegaconf librosa huggingface-hub lightning beat-this==1.1.0 pedalboard onnx==1.24.0 onnxruntime==1.32.0",
            source,
        )
    if names & {"qwen", "qwen17", "align"}:
        # This local transcribe + forced alignment path is tested separately
        # from the upstream demo servers. Keep its Transformers API pinned.
        environment(
            "qpy",
            "transformers==4.57.6 nagisa==0.3.2 soynlp==0.0.493 accelerate==1.16.0 qwen-omni-utils==0.0.9 librosa==1.0.1 sox pytz",
            ["QwenLM/Qwen3-ASR@7c6daf77a2421100f5fb066495372c00129d39ff"],
        )
    if "kara" in names:
        py = environment(
            "kara",
            "transformers==5.27.1 safetensors librosa phonemizer nltk num2words pyphen fasttext-wheel pykakasi Janome jaconv pypinyin OpenCC ToJyutping pythainlp uroman",
            ["hcx-labs/echora-kara@36924a823eae724acad1e23abf0957f6dc428316"],
        )
        run(py, "-m", "nltk.downloader", "-d", root / "nltk_data", "cmudict")
        run(py, "-I", "-c", "import nltk; nltk.data.find('corpora/cmudict')")
    if "tract" in names:
        py = environment("tract")
        run(
            "uv",
            "pip",
            "install",
            "--python",
            py,
            "--index",
            "https://download.pytorch.org/whl/cpu",
            "torch==2.8.0+cpu",
            "torchaudio==2.8.0+cpu",
        )
        run(
            "uv",
            "pip",
            "install",
            "--python",
            py,
            "tensortract2==0.0.4",
            "vocaltractlab-cython==0.0.17",
            "transformers==4.55.4",
            "numpy==2.5.5",
            "scipy==1.18.1",
        )
    if "stars" in names:
        repo = root / "STARS"
        commit = "f0e43e96cfe953f71a6cf9efd8b908b2c9d7e167"
        if not repo.exists():
            run("git", "clone", "https://github.com/gwx314/STARS.git", repo)
            run("git", "-C", repo, "checkout", "--detach", commit)
        if (
            subprocess.check_output(
                ["git", "-C", repo, "rev-parse", "HEAD"], text=True
            ).strip()
            != commit
        ):
            raise ValueError("Unexpected STARS checkout")
        py = environment(
            "starsenv",
            "numpy==1.26.4 pypinyin jieba nltk pandas pydub num2words pyopenjtalk",
        )
        run(
            "uv",
            "pip",
            "install",
            "--python",
            py,
            "-r",
            repo / "requirements.txt",
            "numpy==1.26.4",
            "librosa==0.11.0",
            "setuptools<81",
        )
for key in sorted(names - {"gt"}):
    pack = packs[key]
    for file, sha in pack["files"].items():
        install(
            root / "weights" / pack["folder"] / file,
            pack["urls"][file] if "urls" in pack else pack["url"] + quote(file),
            sha,
        )
    print("Verified", key)

if "kara" in names:
    # The pip wheel omits the document/line language detector. The exact
    # digest is required by upstream's v3-sung rules, even in offline mode.
    install(
        root / "resources/lid.176.ftz",
        "https://dl.fbaipublicfiles.com/fasttext/supervised-models/lid.176.ftz",
        "8f3472cfe8738a7b6099e8e999c3cbfae0dcd15696aac7d7738a8039db603e83",
    )
    print("Verified fastText lid.176")

if "stars" in names and not args.verify:
    # A one-time reader for the pre-ZIP checkpoint. Do not disable
    # weights_only or change the original upstream asset.
    with tempfile.TemporaryDirectory(dir=root) as temp:
        legacy = Path(temp) / "reader"
        run("uv", "venv", "--python", "3.12", legacy)
        reader = legacy / "bin/python"
        run(
            "uv",
            "pip",
            "install",
            "--python",
            reader,
            "torch==2.8.0+cpu",
            "numpy==1.26.4",
            "--index",
            "https://download.pytorch.org/whl/cpu",
        )
        run(reader, here / "repack-stars.py", root)

if "gt" in names:
    url = "https://huggingface.co/datasets/AaronZ345/GTSinger/resolve/d78cd68d00135b1995da03f25fccb3a221efd8c1/"
    for name, sha in json.loads((here / "gt-subset.json").read_text()).items():
        path = root / "gts" / name
        for file in (path, path.with_suffix(".wav")):
            install(file, url + quote(file.relative_to(root / "gts").as_posix()))
        if (
            hashlib.sha256(
                path.read_bytes() + path.with_suffix(".wav").read_bytes()
            ).hexdigest()
            != sha
        ):
            raise ValueError(path)
    print("Verified GTSinger subset")
    if not args.verify:
        dest = here.parent / "public/runtime/engines/gt/techniques.onnx"
        dest.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
            output = Path(tmp) / dest.name
            run(root / "py/bin/python", here / "train_gt.py", root / "gts", output)
            output.replace(dest)
