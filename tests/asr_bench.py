"""Compare the installed offline Qwen pipeline on the bundled Korean reading."""

import json
import os
import subprocess
import wave
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from time import perf_counter

import numpy as np
import soxr


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("--model", choices=["qwen", "qwen17"], default="qwen")
    parser.add_argument("--pairs", type=int, default=1)
    args = parser.parse_args()
    root = Path(os.environ["STVORHY_ENGINES"]).resolve()
    with wave.open("public/readings/ko_kr.wav") as wav:
        assert wav.getnchannels() == 1 and wav.getsampwidth() == 2
        pcm = (
            np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(
                np.float32
            )
            / 32768
        )
        data = soxr.resample(pcm, wav.getframerate(), 44100).astype("<f4").tobytes()
    cases = [("before", args.before), ("after", Path.cwd())]
    first = None
    for pair in range(args.pairs):
        for side, folder in cases:
            start = perf_counter()
            raw = subprocess.check_output(
                [
                    root / "qpy/bin/python",
                    "-I",
                    folder / "tools/local-engine.py",
                    args.model,
                ],
                input=data,
                timeout=600,
            )
            words = json.loads(raw)
            print(
                json.dumps(
                    {
                        "model": args.model,
                        "side": side,
                        "pair": pair,
                        "seconds": perf_counter() - start,
                        "count": len(words),
                        "digest": sha256(raw).hexdigest(),
                    }
                ),
                flush=True,
            )
            assert words and all(
                0 <= word["t"] < len(data) / 4 / 44100 for word in words
            )
            first = first or words
            assert words == first
        cases.reverse()


if __name__ == "__main__":
    main()
