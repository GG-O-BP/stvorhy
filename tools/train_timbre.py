"""Rebuild the supplemental belt and breathiness model from VocalSet 1.2.

Use the unmodified data_by_technique directory. Only training files listed in
timbre-train.txt are opened. Spectrum input matches src/audio/models.ts.
"""

import argparse
import hashlib
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from torch import nn

HERE = Path(__file__).resolve().parent
DIGEST = "29e26fda4e93ef3328b9855685d61add65332abf53e43087631c4fef90a319d9"


def downsample(samples, centers):
    # Integral over each output sample, as in sample16. Zero-pad at the edges.
    integral = np.concatenate(([0], np.cumsum(samples, dtype=np.float64)))
    t = centers[:, None] + np.arange(-2000, 2001) * 44100 / 16000
    i = np.floor(t).astype(int)
    fraction = t - i
    np.clip(i, 0, len(samples) - 1, out=i)
    values = integral[i] + samples[i] * fraction
    values[t < 0] = 0
    values[t >= len(samples)] = integral[-1]
    return (np.diff(values) * 16000 / 44100).astype("float32")


def spectra(pcm):
    idx = np.arange(9)[:, None] * 372 + np.arange(1024)
    frames = pcm[:, idx] * np.hanning(1025)[:-1]
    return np.abs(np.fft.rfft(frames, axis=2)[:, :, :512]).astype("float32")


def dataset(root):
    originals, modulated, labels = [], [], []
    digest = hashlib.sha256()
    for name in (HERE / "timbre-train.txt").read_text().splitlines():
        technique = name.split("_")[2]
        source = root / technique / name
        digest.update(hashlib.sha256(source.read_bytes()).digest())
        samples, rate = sf.read(source)
        if rate != 44100 or samples.ndim != 1:
            raise ValueError(name)
        centers = np.arange(0, len(samples), int(0.192 * rate))
        pcm = downsample(samples, centers)
        voiced = np.mean(pcm**2, axis=1) > 10 ** (-50 / 10)
        if voiced.sum() < 2:
            continue
        # Vary pitch without changing the source's timbre targets.
        omega = 2 * np.pi * 5.5 / rate
        t = np.arange(len(samples))
        positions = t + np.sin(omega * t) * (np.log(2) * 50 / 1200) / omega
        varied = np.interp(positions, t, samples, left=0, right=0)
        originals.append(spectra(pcm[voiced]))
        modulated.append(spectra(downsample(varied, centers[voiced])))
        labels.extend([[int(technique == "belt"), int(technique == "breathy")]] * voiced.sum())
    if digest.hexdigest() != DIGEST:
        raise ValueError("Training audio does not match the VocalSet 1.2 manifest")
    return (
        torch.from_numpy(np.vstack(originals)),
        torch.from_numpy(np.vstack(modulated)),
        torch.Tensor(labels),
    )


class Timbre(nn.Module):
    def __init__(self):
        super().__init__()
        self.local = nn.Sequential(
            nn.Conv1d(3, 16, 7, 2, 3),
            nn.BatchNorm1d(16),
            nn.SiLU(),
            nn.Conv1d(16, 16, 7, 2, 3),
            nn.BatchNorm1d(16),
            nn.SiLU(),
            nn.AvgPool1d(16),
            nn.Flatten(),
        )
        self.head = nn.Sequential(
            nn.BatchNorm1d(224), nn.Dropout(0.25), nn.Linear(224, 64),
            nn.SiLU(), nn.Dropout(0.3), nn.Linear(64, 2),
        )

    def forward(self, x):
        power = x * x
        relative = power / (power.mean(dim=(1, 2), keepdim=True) + 1e-10) + 1e-7
        log = torch.log(relative)
        average = log.mean(1)
        change = (log[:, 1:] - log[:, :-1]).abs().mean(1)
        contrast = torch.log(relative.mean(1)) - average
        local = self.local(torch.stack([average / 5, change, contrast], dim=1))
        energy = torch.log(relative.view(-1, 9, 32, 16).mean(3))
        bands = [
            energy.mean(1) / 5,
            (energy - log.view(-1, 9, 32, 16).mean(3)).mean(1),
            change.view(-1, 32, 16).mean(2),
        ]
        return self.head(torch.cat([local, *bands], 1))


def train(root):
    torch.set_num_threads(3)
    torch.manual_seed(372)
    model = Timbre()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=torch.tensor([1.5, 1.25]))
    freq = torch.linspace(-0.5, 0.5, 512)[None, None, :]
    x, mod, y = dataset(root)
    print(len(x), "windows", flush=True)
    for epoch in range(21):
        if epoch in (13, 18):
            for group in optimizer.param_groups:
                group["lr"] *= 0.3
        for i in torch.randperm(len(y)).split(256):
            n = len(i)
            z = torch.where(torch.rand(n, 1, 1) > 0.4, x[i], mod[i])
            z = z * torch.exp(0.7 * freq * torch.randn(n, 1, 1))
            loss = loss_fn(model(z), y[i] * 0.96 + 0.02)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
    return nn.Sequential(model, nn.Sigmoid()).eval()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data_by_technique", type=Path)
    parser.add_argument("--output", type=Path, default=HERE.parent / "public/models/timbre.onnx")
    args = parser.parse_args()
    torch.onnx.export(
        train(args.data_by_technique),
        torch.zeros(1, 9, 512),
        str(args.output),
        input_names=["magnitudes"],
        output_names=["scores"],
        opset_version=17,
        dynamo=False,
    )
