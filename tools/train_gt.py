"""Train the independent Korean singing-technique heads. CC BY-NC-SA 4.0.
Takes only the labelled GTSinger subset listed by the manifest. No user data.
python tools/train_gt.py /path/to/gts /path/to/techniques.onnx
"""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from torch import nn
from train_timbre import Timbre, spectra, downsample

labels = ("mix", "falsetto", "breathy", "pharyngeal", "glissando", "vibrato")


def dataset(root):
    files = json.loads(Path(__file__).with_name("gt-subset.json").read_text())
    x, y, singers = [], [], []
    for name, digest in files.items():
        path = root / name
        wav = path.with_suffix(".wav")
        if hashlib.sha256(path.read_bytes() + wav.read_bytes()).hexdigest() != digest:
            raise ValueError(name)
        words = json.loads(path.read_text())
        pcm, sr = sf.read(wav, dtype="float32")
        if sr != 44100:
            import soxr

            pcm = soxr.resample(pcm, sr, 44100)
        centers, targets = [], []
        for word in words:
            if not word.get("word") or word["word"] in ["<SP>", "<AP>"]:
                continue
            for i, (a, b) in enumerate(zip(word["ph_start"], word["ph_end"])):
                if b - a < 0.065:
                    continue
                # One target per annotated phone, with additional samples on held vowels.
                for t in (
                    np.linspace(a + 0.03, b - 0.03, max(1, round((b - a) / 0.125)))
                    if b - a > 0.2
                    else [(a + b) / 2]
                ):
                    centers.append(round(t * 44100))
                    targets.append([int(word[k][i]) for k in labels])
        if centers:
            x.append(spectra(downsample(pcm, np.array(centers))))
            y.extend(targets)
            singers.extend([Path(name).parts[1]] * len(centers))
    return torch.from_numpy(np.vstack(x)), torch.Tensor(y), np.asarray(singers)


def train(x, y):
    torch.manual_seed(744)
    model = Timbre()
    model.head[-1] = nn.Linear(64, len(labels))
    opt = torch.optim.AdamW(model.parameters(), lr=0.003)
    positives = y.sum(0)
    if positives.min() < 10:
        raise ValueError(positives)
    weight = ((len(x) - positives) / positives).clamp(1, 25)
    loss = nn.BCEWithLogitsLoss(pos_weight=weight)
    for epoch in range(9):
        for i in torch.randperm(len(y)).split(128):
            if len(i) < 2:
                continue
            opt.zero_grad()
            # Vary the spectral scale per example to discourage learning
            # only the singer or key. Drop a narrow band at random.
            ratios = torch.empty(len(i), 1).uniform_(0.88, 1.12)
            bins = torch.arange(512) * ratios
            idx = bins.long().clamp(max=511)
            frac = (bins - idx).clamp(max=1)[:, None, :]
            src = x[i]
            left = src.gather(2, idx[:, None, :].expand(-1, 9, -1))
            right = src.gather(
                2, (idx + 1).clamp(max=511)[:, None, :].expand(-1, 9, -1)
            )
            jittered = left + (right - left) * frac
            mask = (torch.arange(512) - torch.randint(512, (len(i), 1))).abs() > 4
            loss(model(jittered * mask[:, None, :]), y[i]).backward()
            opt.step()
    return nn.Sequential(model, nn.Sigmoid()).eval()


if __name__ == "__main__":
    torch.set_num_threads(3)
    x, y, singers = dataset(Path(sys.argv[1]))
    print(len(y), y.sum(0), flush=True)
    # Count every annotated window once. One singer has no positive
    # falsetto examples, so report the pooled out-of-singer result.
    pred = torch.zeros_like(y, dtype=torch.bool)
    for singer in sorted(set(singers)):
        held = torch.from_numpy(singers == singer)
        m = train(x[~held], y[~held])
        with torch.no_grad():
            pred[held] = m(x[held]) >= 0.5
            print(
                singer,
                "positive support",
                y[held].sum(0).tolist(),
                "predicted",
                pred[held].sum(0).tolist(),
                flush=True,
            )
    print(
        "Pooled leave-one-singer-out F1",
        2 * (pred * y).sum(0) / (pred.sum(0) + y.sum(0)),
        flush=True,
    )
    model = train(x, y)
    torch.onnx.export(
        model,
        x[:1],
        sys.argv[2],
        opset_version=17,
        input_names=["magnitudes"],
        output_names=["techniques"],
        dynamo=False,
    )
