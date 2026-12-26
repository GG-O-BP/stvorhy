"""Measure the Tauri separators on locally supplied, labeled MIR-1K WAV files.

Only the dual-mono mix enters inference. Wall time includes process startup and
weight loading. Prepare the native release example as described in tests/README.md.
"""

import argparse
import json
from pathlib import Path
import subprocess
from time import perf_counter

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly


def si_sdr(estimate, target):
    target = target - target.mean()
    estimate = estimate - estimate.mean()
    clean = target * (estimate @ target) / (target @ target)
    return 10 * np.log10(np.sum(clean**2) / np.sum((estimate - clean) ** 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mir", type=Path)
    parser.add_argument("--cpu", action="store_true")
    parser.add_argument("--count", type=int, default=6)
    args = parser.parse_args()
    models = ["neri", "gabor"]
    paths = sorted(args.mir.glob("*.wav"))[: args.count]
    assert len(paths) == args.count
    for i, path in enumerate(paths):
        content, rate = sf.read(path)
        assert rate == 16000 and content.shape[1] == 2
        song = resample_poly(content, 441, 160, axis=0)
        wave = song.mean(axis=1)
        row = {
            "clip": path.stem,
            "seconds": len(wave) / 44100,
            "input": si_sdr(wave, song[:, 1]),
        }
        for model in models if i % 2 == 0 else reversed(models):
            command = ["node", "--experimental-strip-types", "tests/separation_bench.mjs", model]
            if args.cpu:
                command.append("cpu")
            wall = perf_counter()
            data = subprocess.check_output(command, input=wave.astype("<f4").tobytes())
            elapsed = perf_counter() - wall
            voice = np.frombuffer(data, dtype="<f4").astype(float)
            assert len(voice) == len(wave) and np.isfinite(voice).all()
            row[model] = {
                "wall": elapsed,
                "vocal": si_sdr(voice, song[:, 1]),
                "bed": si_sdr(wave - voice, song[:, 0]),
            }
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    main()
