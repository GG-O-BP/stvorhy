"""Train the small clean/distorted voice classifier. See MODELS.md for provenance.
Run from the data directory with EMVD parquet shards 0.parquet ... 2.parquet.
"""

import io
from pathlib import Path
import numpy as np
import pyarrow.parquet as pq
import soundfile as sf
from scipy.signal import resample_poly
import torch
from torch import nn

torch.manual_seed(534)
torch.set_num_threads(4)
frames = []
labels = []
singers = []
for i in range(3):
    for batch in pq.ParquetFile(f"{i}.parquet").iter_batches(batch_size=16):
        for row in batch.to_pylist():
            if row["type"] != "Technique":
                continue
            wave, sr = sf.read(
                io.BytesIO(row["audio"]["bytes"]), dtype="float32", always_2d=True
            )
            wave = resample_poly(wave.mean(1), 16000, sr)
            # Reject pauses and soft consonants, retain non-overlapping 250 ms windows
            chunks = torch.from_numpy(wave).unfold(0, 4000, 4000)
            rms = (chunks**2).mean(1).sqrt()
            chunks = chunks[rms > rms.max() * 0.13]
            if len(chunks):
                frames.append(chunks.contiguous())
                singers.extend([row["singer_id"]] * len(chunks))
                labels.extend([row["name"] != "ClearVoice"] * len(chunks))
x = torch.cat(frames)
y = torch.tensor(labels, dtype=torch.float32)
test = torch.tensor([s % 5 == 0 for s in singers])
print(
    "train / test",
    (~test).sum(),
    test.sum(),
    "test singers",
    sorted(set(np.array(singers)[test.numpy()])),
)


class Spectrum(nn.Module):
    def __init__(self):
        super().__init__()
        # Fixed sin/cos basis equivalent to a periodic Hann-windowed 512-point DFT
        phase = torch.arange(256)[:, None] * torch.arange(512) * (np.pi / 256)
        matrix = torch.cat([phase.cos(), phase.sin()]) * torch.hann_window(512)
        self.register_buffer("matrix", matrix[:, None, :])

    def forward(self, x):
        x = x / (x.square().mean(-1, keepdim=True) + 1e-10).sqrt()
        a, b = nn.functional.conv1d(x[:, None], self.matrix, stride=160).chunk(2, dim=1)
        log = (a.square() + b.square() + 0.01).log()
        return log[:, None] / 5


spec = Spectrum()
net = nn.Sequential(
    nn.Conv2d(1, 12, (7, 3), stride=(2, 1), padding=(3, 1)),
    nn.BatchNorm2d(12),
    nn.ReLU(),
    nn.MaxPool2d(2),
    nn.Conv2d(12, 24, 3, padding=1),
    nn.BatchNorm2d(24),
    nn.ReLU(),
    nn.MaxPool2d(2),
    nn.Conv2d(24, 32, 3, padding=1),
    nn.BatchNorm2d(32),
    nn.ReLU(),
    nn.MaxPool2d((2, 1)),
    nn.Conv2d(32, 32, 3, padding=1),
    nn.BatchNorm2d(32),
    nn.ReLU(),
    nn.AdaptiveAvgPool2d((1, 1)),
    nn.Flatten(),
    nn.Dropout(0.15),
    nn.Linear(32, 1),
)
data = torch.cat([spec(chunk) for chunk in x.split(256)])
opt = torch.optim.AdamW(net.parameters(), lr=0.003)
loss_fn = nn.BCEWithLogitsLoss(
    pos_weight=((~test).sum() - y[~test].sum()) / y[~test].sum()
)
train_ids = torch.where(~test)[0]
for epoch in range(14):
    if epoch == 10:
        opt.param_groups[0]["lr"] = 0.0006
    net.train()
    for ids in train_ids[torch.randperm(len(train_ids))].split(96):
        opt.zero_grad()
        batch = data[ids]
        # Change spectral tilt and noise floor, approximating different microphones
        tilt = (
            torch.randn(len(ids), 1, 1, 1)
            * 0.22
            * torch.linspace(-1, 1, 256)[None, None, :, None]
        )
        base = torch.rand(len(ids), 1, 1, 1) * 1.05 - 0.96
        augmented = torch.maximum(batch + tilt, base + torch.randn_like(batch) * 0.12)
        loss = loss_fn(net(augmented).flatten(), y[ids])
        loss.backward()
        opt.step()
    print(epoch, float(loss.detach()))
net.eval()
with torch.no_grad():
    score = (
        torch.cat([net(batch) for batch in data[test].split(128)]).sigmoid().flatten()
    )
    truth = y[test].bool()
    print("held out, threshold .5, rows clean/distorted, cols clean/distorted")
    print(torch.bincount(truth.long() * 2 + (score > 0.5)).reshape(2, 2))
    print("accuracy", (truth == (score > 0.5)).float().mean())
out = Path(__file__).resolve().parents[1] / "public" / "models"
model = nn.Sequential(spec, net, nn.Sigmoid()).eval()
torch.onnx.export(
    model,
    x[:1],
    str(out / "distortion.onnx"),
    opset_version=17,
    dynamo=False,
    input_names=["audio"],
    output_names=["rough"],
)
