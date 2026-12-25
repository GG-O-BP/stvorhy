"""Compare the shipped SC-Former and an external SCNet export on short MIR-1K clips.

The first channel is backing, the second vocals. Only their dual-mono mean
enters either model. The targets and audio never leave this host. The supplied
SCNet checkpoint is optional, never downloaded, installed or shipped here.
"""

import argparse
import hashlib
import json
from pathlib import Path
from time import perf_counter, process_time

import numpy as np
import onnxruntime as ort
import soundfile as sf
from scipy.signal import resample_poly

N, H = 4096, 1024


def run(session, spec):
    x = np.stack([spec.real, spec.imag] * 2)[None].astype("f")
    y = session.run(None, {session.get_inputs()[0].name: x})[0]
    # Last stereo pair is vocals in SCNet. SC-Former returns only vocals.
    l, li, r, ri = y.reshape(-1, *spec.shape)[-4:]
    return ((l + r) + 1j * (li + ri)) * 0.5


def frames(x):
    return np.lib.stride_tricks.sliding_window_view(x, N)[::H]


def add(x):
    out = np.zeros((len(x) - 1) * H + N)
    for i, frame in enumerate(x):
        out[i * H : i * H + N] += frame
    return out


def sc_former(session, wave):
    # Match src/audio/separate.ts, including endpoint Hann, missing Nyquist
    # and the 16-hop crossfade. NumPy FFT is the common CPU reference here.
    window = np.hanning(N + 2)[1:-1]
    norm = np.sum(window.reshape(4, H) ** 2, axis=0)
    overlap, length = 16 * H, 253 * H
    fade = 0.5 - 0.5 * np.cos(np.pi * np.arange(overlap) / overlap)
    result = np.zeros(len(wave))
    for start in range(0, len(wave), length - overlap):
        block = wave[start : start + length]
        pcm = np.pad(block, (3 * H, 3 * H + length - len(block)))
        spec = np.fft.rfft(frames(pcm) * window).T[:-1]
        y = run(session, spec)
        time = np.fft.irfft(np.pad(y.T, ((0, 0), (0, 1))), n=N)
        wet = add(time * window)[3 * H : 3 * H + length] / np.tile(norm, 253)
        if start:
            wet[:overlap] = (
                result[start : start + overlap] * (1 - fade) + wet[:overlap] * fade
            )
        result[start : start + len(block)] = wet[: len(block)]
        if start + len(block) == len(wave):
            break
    return result


def scnet(session, wave):
    # One segment per clip, per the export card. Do not mix ground truth into
    # the reference signal or retime the prediction to improve the score.
    n = 11 * 44100
    if len(wave) > n:
        raise ValueError("This benchmark accepts complete clips up to 11 seconds")
    scale = np.std(wave)
    segment = np.pad(
        (wave - wave.mean()) / scale,
        (0, n - len(wave)),
        mode="reflect" if len(wave) > n / 2 else "constant",
    )
    padded = np.pad(segment, (0, 475 * H - n))
    z = frames(np.pad(padded, (N // 2, N // 2), mode="reflect"))
    spec = np.fft.rfft(z, norm="ortho").T
    y = run(session, spec)
    time = np.fft.irfft(y.T, n=N, norm="ortho")
    sample = slice(N // 2, N // 2 + len(wave))
    return scale * add(time)[sample] / add(np.ones_like(time))[sample]


def si_sdr(estimate, target):
    target = target - target.mean()
    estimate = estimate - estimate.mean()
    clean = target * (estimate @ target) / (target @ target)
    return 10 * np.log10(np.sum(clean**2) / np.sum((estimate - clean) ** 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mir", type=Path)
    parser.add_argument("scnet", type=Path)
    parser.add_argument("--count", type=int, default=6)
    args = parser.parse_args()
    with args.scnet.open("rb") as stream:
        assert (
            hashlib.file_digest(stream, "sha256").hexdigest()
            == "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845"
        )
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = opt.inter_op_num_threads = 1
    opt.enable_cpu_mem_arena = False
    sessions = []
    for method, path in [
        (sc_former, "public/models/sc-former-256.onnx"),
        (scnet, args.scnet),
    ]:
        start = perf_counter()
        model = ort.InferenceSession(str(path), opt, providers=["CPUExecutionProvider"])
        print(
            json.dumps({"name": method.__name__, "init": perf_counter() - start}),
            flush=True,
        )
        sessions.append((method, model))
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
        for method, session in sessions if i % 2 == 0 else reversed(sessions):
            wall, cpu = perf_counter(), process_time()
            voice = method(session, wave)
            elapsed = perf_counter() - wall
            used = process_time() - cpu
            assert len(voice) == len(wave) and np.isfinite(voice).all()
            row[method.__name__] = {
                "wall": elapsed,
                "cpu": used,
                "vocal": si_sdr(voice, song[:, 1]),
                "bed": si_sdr(wave - voice, song[:, 0]),
            }
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    main()
