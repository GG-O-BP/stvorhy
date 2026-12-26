"""Build Stvorhy's portable reference bank or infer contours with the local models.

Only synthetic VocalTractLab utterances are used to build the bank. No downloads,
audio files, or user paths in the live protocol. See MODELS.md for the pinned inputs.
"""

import argparse
import json
import os
import select
import sys
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")

import numpy as np
import torch
import vocaltractlab_cython as vtl
from scipy.signal import resample_poly
from tensortract2.modules.motor_encoder import ConformerEncoder
from tensortract2.modules.vtl import MotorProcessor
from tensortract2.modules.wavlm import SSL
from transformers import WavLMModel

PARTS = {"upper": 34, "lower": 28, "tongue": 37, "epiglottis": 7}
VOWELS = "aeiouEIOU2y@9Y"
PITCHES = (96, 121, 151, 178, 208, 249, 292, 346, 405)
# 80 states * 220 samples, an integer number of internal synthesis steps per state.
STATES, STEP = 80, 220
SPAN = STATES * STEP


class Inversion:
    def __init__(self, root):
        torch.set_num_threads(4)
        # TensorTract2.encode without downloading WavLM or loading the speech
        # generator and speaker embedding networks. Use the original 50 Hz grid.
        self.ssl = SSL(
            WavLMModel.from_pretrained(root / "wavlm", local_files_only=True)
        ).eval()
        self.encoder = ConformerEncoder().eval()
        self.encoder.load_state_dict(
            torch.load(root / "tt2.pt", map_location="cpu", weights_only=True)[
                "encoder"
            ]
        )
        self.device = "cpu"
        for backend in ("cuda", "xpu", "mps"):
            api = getattr(torch, backend, None)
            if api is not None and api.is_available():
                try:
                    self.ssl.to(backend)
                    self.encoder.to(backend)
                    self.device = backend
                    break
                except (RuntimeError, NotImplementedError):
                    self.ssl.cpu()
                    self.encoder.cpu()
        self.motor = MotorProcessor()
        vtl.calculate_tongueroot_automatically(True)

    @torch.inference_mode()
    def controls(self, samples):
        x = torch.from_numpy(resample_poly(samples, 160, 441).astype("float32"))
        def encode():
            audio = x[None].to(self.device)
            lengths = torch.tensor([len(x)], device=self.device)
            encoded, _ = self.encoder(*self.ssl(audio, lengths))
            return encoded[0].cpu()

        try:
            encoded = encode()
        except (RuntimeError, NotImplementedError):
            if self.device == "cpu":
                raise
            self.ssl.cpu()
            self.encoder.cpu()
            self.device = "cpu"
            encoded = encode()
        motor = self.motor.denorm(encoded).numpy().T
        # As in MotorProcessor.tensor_to_series, retain the speaker prototype's
        # TRX/TRY (computed by VTL) and insert TS1/2/3 after them. No glottal data.
        tract = np.tile(self.motor.proto_shape[:19], (len(motor), 1))
        tract[:, :14] = motor[:, :14]
        tract[:, 16:] = motor[:, 14:17]
        return tract


def outlines(controls):
    paths = vtl.get_outlines(controls)
    if any(paths[key].shape != (n, 2) for key, n in PARTS.items()):
        raise ValueError("Unexpected JD3 contours")
    # The lip opening in front view uses the medial edge of each half-surface,
    # projected onto the coronal plane. The drawing mirrors it about z = 0.
    lips = [vtl.get_surface_vertices(controls, index)[:, 4, 2:0:-1] for index in (4, 5)]
    points = np.concatenate([*(paths[key] for key in PARTS), *lips]).flatten()
    if points.size != 248 or not np.isfinite(points).all() or abs(points).max() > 16:
        raise ValueError("Invalid JD3 coordinates")
    return points


def envelope(samples):
    # Same 2048-point periodic Hann and overlapping bands as estimate.ts.
    frames = np.lib.stride_tricks.sliding_window_view(samples, 2048)[::512]
    bins = abs(np.fft.rfft(frames * np.hanning(2049)[:-1])) ** 2
    hz = np.fft.rfftfreq(2048, 1 / 44100)
    centers = np.arange(1, 33) * 125
    filters = np.maximum(0, 1 - abs(hz[:, None] - centers) / 250) ** 2
    power = np.mean(bins, axis=0) @ filters
    log = np.log(power / power.max() + 1e-6) + 2 * np.log(centers)
    return ((log - log.mean()) / log.std()).round(4).tolist()


def write_bank(target, data):
    bank = {}
    for name, rows in data.items():
        # Use the generating pose as the anatomical anchor. Do not relearn
        # a known surface from its sound. TensorTract2 disagreement over the
        # pitch sweep is a cue to soften the highlight, not a probability.
        target_pose = outlines(vtl.get_shape(name, "tract"))
        inferred = np.stack([outlines(motor) for motor, _ in rows])

        def gap(p):
            return p[..., 229] - p[..., 247]

        def height(p):
            return p[..., 125:192:2].max(axis=-1)

        difference = np.hypot(
            gap(inferred) - gap(target_pose),
            height(inferred) - height(target_pose),
        )
        bank[name] = {
            "shape": target_pose.round(4).tolist(),
            "disagreement": round(float(np.median(difference)), 4),
            "spectra": [envelope(audio) for _, audio in rows],
        }
    # A fixed, unvoiced reference. It is never used to classify input.
    rest = outlines(vtl.get_shape("@", "tract")).round(4).tolist()
    target.write_text(
        json.dumps({"rest": rest, "bank": bank}, separators=(",", ":")) + "\n"
    )


def serve(model):
    # One 400 ms window in, one set of 124 planar points out. No retained
    # utterances or cross-session state. Exit after the tab stops requesting.
    size = 17640 * 4
    while select.select([sys.stdin], [], [], 15)[0]:
        packet = sys.stdin.buffer.read(size)
        if len(packet) != size:
            return
        audio = np.frombuffer(packet, dtype="<f4")
        if not np.isfinite(audio).all():
            raise ValueError("PCM")
        motor = model.controls(audio)
        del audio, packet
        contour = outlines(motor[-5:-2].mean(axis=0))
        sys.stdout.buffer.write(contour.astype("<f4").tobytes())
        sys.stdout.buffer.flush()


def utterance(hz, order):
    states = np.stack([vtl.get_shape(name, "tract") for name in order])
    tract = np.repeat(states, STATES, axis=0)
    for i in range(STATES, len(tract), STATES):
        tract[i - 10 : i + 10] = np.linspace(tract[i - 11], tract[i + 10], 20)
    glottis = np.tile(vtl.get_shape("modal", "glottis"), (len(tract), 1))
    glottis[:, 0] = hz * (
        1 + 0.035 * np.sin(np.arange(len(tract)) * 2 * np.pi / STATES)
    )
    signal = vtl.synth_block(tract, glottis, state_samples=STEP)
    return signal * (0.5 / abs(signal).max())


def build(model, target):
    data = {v: [] for v in VOWELS}
    rng = np.random.default_rng(448)
    for hz in PITCHES:
        order = rng.permutation(list(VOWELS))
        audio = utterance(hz, order)
        motor = model.controls(audio)
        for i, vowel in enumerate(order):
            mid = int((i + 0.5) * SPAN)
            frame = round(mid * 50 / 44100)
            data[vowel].append(
                (
                    motor[frame - 5 : frame + 5].mean(axis=0),
                    audio[mid - 4096 : mid + 4096],
                )
            )
        print("TensorTract2 × VocalTractLab", hz, file=sys.stderr, flush=True)
    write_bank(target, data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--build", type=Path)
    args = parser.parse_args()
    model = Inversion(args.root)
    if args.build:
        build(model, args.build)
    else:
        serve(model)
