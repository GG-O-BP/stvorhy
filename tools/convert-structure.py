"""Reproduce the offline structure assets from pinned local upstream files."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
import onnx
from onnx import numpy_helper
from onnxruntime.quantization import QuantType, quantize_dynamic


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sparse(bank):
    rows = []
    for row in bank:
        nz = np.flatnonzero(row)
        rows.append([int(nz[0]), *map(float, row[nz[0] : nz[-1] + 1])])
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("beat", type=Path, help="nilsbc/beat-this-onnx directory")
    parser.add_argument("link", type=Path, help="elicwhite/LinkSeg-web checkout")
    parser.add_argument(
        "out", type=Path, help="empty output folder, separate from public"
    )
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    if any(args.out.iterdir()):
        parser.error("choose an empty folder")
    model = args.beat / "beat_this_final0.onnx"
    mel = args.beat / "logmel.onnx"
    for file, expected in [
        (model, "a7e2c68b27f9db6a73416017f784ea8551a01373f4955a98db018827760c4a14"),
        (mel, "f5afa499f5a42b05ea89a214561170cd4b76f92d67d3227f7c9833e8d79bbb43"),
    ]:
        if digest(file) != expected:
            parser.error("unexpected version of " + file.name)
    beat = numpy_helper.to_array(onnx.load(mel).graph.initializer[1]).T
    section = np.asarray(
        json.loads((args.link / "src/mel-fb.json").read_text())["fb"], dtype=np.float32
    )
    (args.out / "melBanks.json").write_text(
        json.dumps(
            dict(beat=sparse(beat), section=sparse(section)), separators=(",", ":")
        )
        + "\n"
    )
    shutil.copyfile(args.link / "hf/linkseg_7c.onnx", args.out / "linkseg.onnx")
    quantize_dynamic(
        str(model),
        str(args.out / "beats.onnx"),
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
        per_channel=True,
    )
    if args.beat.joinpath("beat_this_small0.onnx").exists():
        measure(args.beat, args.out / "beats.onnx")
    manifest = Path(__file__).resolve().parents[1] / "MODELS.sha256"
    hashes = {
        Path(path).name: value
        for value, path in (row.split() for row in manifest.read_text().splitlines())
    }
    for file in sorted(args.out.iterdir()):
        actual = digest(file)
        print(file.name, actual)
        if actual != hashes[file.name]:
            raise ValueError(f"reproduction mismatch: {file.name}")


def measure(beat, quantized):
    import onnxruntime as ort
    from scipy.signal import find_peaks

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2

    def load(path):
        return ort.InferenceSession(
            str(path), sess_options=opts, providers=["CPUExecutionProvider"]
        )

    front = load(beat / "logmel.onnx")
    cases = []
    for bpm in (76, 107, 149, 180):
        w = np.zeros(30 * 22050)
        times = np.arange(0.25, 29, 60 / bpm)
        for i, t in enumerate(times):
            k = round(t * 22050)
            d = np.arange(6500) / 22050
            tone = 2 * np.pi * d * (110 * 2 ** ([0, 4, 7, 5, 2, 9, 4, 7][i % 8] / 12))
            w[k : k + len(d)] += (
                0.35
                * (1.45 if i % 4 == 0 else 0.82)
                * (np.sin(tone) + 0.4 * np.sin(2 * tone) + 0.25 * np.sin(6 * tone))
                * np.exp(-d * 9)
            )
            w[k : k + len(d)] += (
                0.27
                * np.sin(2 * np.pi * (59 if i % 2 == 0 else 1200) * d)
                * np.exp(-d * 50)
            )
        features = front.run(None, {"audio": w.astype("float32")[None, :]})[0][
            None, :1500
        ]
        cases.append((bpm, features, times))
    for asset in (
        beat / "beat_this_small0.onnx",
        beat / "beat_this_final0.onnx",
        quantized,
    ):
        model = load(asset)
        for bpm, features, truth in cases:
            beats, _ = model.run(None, {"mel": features})
            points = find_peaks(beats.ravel(), height=0, distance=6)[0] / 50
            hits = sum(np.min(abs(points - t), initial=10) < 0.07 for t in truth)
            print(asset.name, bpm, len(points), len(truth), hits, flush=True)


if __name__ == "__main__":
    main()
