"""Prepare local Japanese singing experiments. Never publish the cache or recordings."""

import argparse
import hashlib
import io
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import onnxruntime as ort
import soundfile as sf

# Disjoint singers and titles. Each pair uses one singer's two songs.
DEVELOPMENT = """
fuyugeshiki fujino_yama
murano_kajiya ryosyuu
donguri_korokoro hotaruno_hikari
sousyunfu hana
koujouno_tsuki momiji
hana warewa_uminoko
chouchou fujino_yama
hoshinoyo momiji
amaryllis frere_jacques
mushino_koe muramatsuri
genkotsuyamano_tanukisan donguri_korokoro
"""
EVALUATION = """
kagome_kagome toryanse
alps_ichimanjaku usagi
katatsumuri momotarou
furusato sakura_sakura
ichigatuichizitu akaikutsu
hato yuki
daikokusama oborodukiyo
tonbi shabondama
akatonbo chatsumi
antagata_dokosa toryanse
harugakita koinobori
"""


def prepare(source, out, remaining):
    index = []
    assert not set(DEVELOPMENT.split()) & set(EVALUATION.split())
    with ZipFile(source) as z:
        tracks = [f for f in z.namelist() if f.endswith(".wav")]
        singers = sorted({name.split("/")[1] for name in tracks})
        plan = (DEVELOPMENT.strip() + "\n" + EVALUATION.strip()).splitlines()
        for i, (singer, titles) in enumerate(zip(singers, plan, strict=True)):
            selected = titles.split()
            if remaining:
                selected = sorted(
                    Path(name).stem.split("__")[-1]
                    for name in tracks
                    if name.split("/")[1] == singer
                    and Path(name).stem.split("__")[-1] not in selected
                )
            for title in selected:
                key = singer + "__" + title
                (path,) = [f for f in tracks if f.endswith("/" + key + ".wav")]
                samples, rate = sf.read(
                    io.BytesIO(z.read(path)),
                    frames=44100 * 24,
                    dtype="float32",
                    always_2d=True,
                )
                assert rate == 44100, key
                samples.mean(axis=1).tofile(out / (key + ".raw"))
                labels = []
                for line in z.read(path[:-3] + "lab").decode("utf-8-sig").splitlines():
                    if not line.strip():
                        continue
                    start, _, symbol = line.split()
                    if int(start) < 24e7:
                        labels.append({"t": int(start) / 1e7, "text": symbol})
                index.append(
                    {
                        "key": key,
                        "split": "remaining"
                        if remaining
                        else ("dev" if i < 11 else "validation"),
                        "labels": labels,
                    }
                )
    (out / "index.json").write_text(json.dumps(index))
    subprocess.run(
        [
            "node",
            "--experimental-strip-types",
            "tests/singing-features.ts",
            *[str(out / row["key"]) for row in index],
        ],
        check=True,
    )
    return index


def run(index, out):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3

    def load(name):
        return ort.InferenceSession(
            f"public/models/{name}.onnx",
            sess_options=options,
            providers=["CPUExecutionProvider"],
        )

    romaji = load("romaji")
    zipa = load("zipa")
    for i, item in enumerate(index):
        for start in [0, 12]:
            key = out / (item["key"] + "-" + str(start))
            pcm = np.fromfile(key.with_suffix(".pcm"), dtype="<f4")
            mel = np.fromfile(key.with_suffix(".mel"), dtype="<f4").reshape(1, -1, 80)
            r = romaji.run(None, {"input_values": pcm[None, :]})[0]
            z = zipa.run(
                None, {"x": mel, "x_lens": np.array([mel.shape[1]], np.int64)}
            )[0]
            assert r.shape == (1, 699, 161) and z.shape[-1] == 127
            r.tofile(key.with_suffix(".r"))
            z.tofile(key.with_suffix(".z"))
        print(i + 1, item["key"], z.shape, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--remaining", action="store_true")
    args = parser.parse_args()
    with args.archive.open("rb") as source:
        if (
            hashlib.file_digest(source, "sha256").hexdigest()
            != "520d6ade3b0d11b3852e9a4d5a4ff1548c937febc6fd626d14d5d14a59a33832"
        ):
            parser.error(
                "Expected the 20220807-2 archive listed in docs/import-methods.md"
            )
    args.output.mkdir(parents=True, exist_ok=True)
    run(prepare(args.archive, args.output, args.remaining), args.output)
