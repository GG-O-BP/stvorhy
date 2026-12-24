"""Exercise the actual offline pipe with the recognizer replaced by an exact input oracle.

Run with the Qwen environment's Python. No model, recording or network required.
"""

import io
import json
import os
import runpy
import sys
import tempfile
import types
from pathlib import Path

import numpy as np
import soxr


class Model:
    @classmethod
    def from_pretrained(cls, *_args, **_kwargs):
        return cls()

    def transcribe(self, audio, **_kwargs):
        chunk, rate = audio
        assert rate == 16000
        expected = reference[self.count * 320000 : (self.count + 1) * 320000]
        np.testing.assert_array_equal(chunk, expected)
        self.count += 1
        item = types.SimpleNamespace(start_time=0.01, end_time=0.05, text="음")
        return [types.SimpleNamespace(time_stamps=types.SimpleNamespace(items=[item]))]

    count = 0


def run(data):
    stdin, stdout, argv = sys.stdin, sys.stdout, sys.argv
    try:
        sys.stdin = types.SimpleNamespace(buffer=io.BytesIO(data))
        result = io.BytesIO()
        sys.stdout = types.SimpleNamespace(buffer=result)
        sys.argv = ["tools/local-engine.py", "qwen"]
        runpy.run_path(sys.argv[0], run_name="__main__")
        return json.loads(result.getvalue())
    finally:
        sys.stdin, sys.stdout, sys.argv = stdin, stdout, argv


with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    for name in [
        "qpy/bin/python",
        "weights/Qwen3-ASR-0.6B/model.safetensors",
        "weights/Qwen3-ForcedAligner-0.6B/model.safetensors",
    ]:
        path = root / name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.touch()
    os.environ["STVORHY_ENGINES"] = d
    sys.modules["qwen_asr"] = types.SimpleNamespace(Qwen3ASRModel=Model)
    for size in [1, 65536, 44100 * 20, 65536 * 29, 44100 * 62 + 311]:
        x = np.sin(np.arange(size) * 0.127).astype("<f4")
        reference = soxr.resample(x, 44100, 16000)
        words = run(x.tobytes())
        assert [w["t"] for w in words] == [
            i / 16000 + 0.01
            for i in range(0, len(reference), 320000)
            if len(reference) - i >= 1600
        ]
    for invalid in [b"", b"x", np.array([np.nan], dtype="<f4").tobytes()]:
        try:
            run(invalid)
        except ValueError:
            continue
        raise AssertionError("invalid PCM accepted")
    print("Qwen streaming, exact input and timestamps OK")
