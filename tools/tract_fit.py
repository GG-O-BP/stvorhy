"""Fit small independent contour/phonation estimators for offline WebViews.

Run with the Python from the local tract pack and Node on PATH. The first
1/16 of the generated files is held out, including all views of each sample.
"""
import argparse
import base64
import json
import subprocess
from pathlib import Path

import numpy as np
import torch
from torch import nn

# Use the very same features and FFT in training and live inference.
EXTRACT = """
import {features} from './src/tract/features.ts';
import {readFileSync} from 'node:fs';
const bytes=readFileSync(0);
const x=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
const n=2049, rows=x.length/n;
const output=new Float32Array(rows * features(x,2048,x[2048]).length);
for(let i=0;i<rows;i++){
  const y=features(x,i*n+2048,x[i*n+2048]);
  output.set(y,i*y.length);
}
process.stdout.write(Buffer.from(output.buffer));
"""


def extract(audio, pitch):
    rows = np.column_stack([audio, pitch]).astype('<f4')
    reply = subprocess.run(
        ['node', '--input-type=module', '-e', EXTRACT],
        input=rows.tobytes(), stdout=subprocess.PIPE, check=True)
    return np.frombuffer(reply.stdout, dtype='<f4').reshape(len(rows), -1)


def dataset(path, batches):
    def load(i):
        with np.load(path / f"{i:04d}.npz") as f:
            return [f[k] for k in ('audio', 'pitch', 'shape', 'controls')]
    audio, pitch, shape, controls = (np.concatenate(d) for d in
                                    zip(*(load(i) for i in range(batches))))
    assert np.isfinite(shape).all() and np.isfinite(controls).all()
    rng = np.random.default_rng(163)
    views = []
    for a, h in [(audio[:, -2048:], pitch), (audio[:, :2048].copy(), pitch.copy())]:
        if views:
            # Modest changes of mic response, SNR and F0 tracking.
            a[:, 1:] += a[:, :-1] * rng.uniform(-.46, .35, (len(a), 1))
            a += rng.standard_normal(a.shape) * np.std(a, axis=1, keepdims=True) * (
                10 ** rng.uniform(-3.2, -1.35, (len(a), 1)))
            h *= 1 + rng.normal(0, .005, len(h))
        views.append(np.concatenate([extract(a[s], h[s]) for s in
                      np.array_split(np.arange(len(a)), max(1, len(a)//4096))]))
    return np.stack(views), shape, controls


def pca(x, n):
    values, vectors = np.linalg.eigh(np.cov(x.T))
    axes = vectors[:, -n:][:, ::-1]
    return (axes * np.sign(axes[np.abs(axes).argmax(0), np.arange(n)])).astype('f')


def velum(shape):
    # 25 samples on the available JD3 velar contour (not an MRI midline).
    i = np.linspace(9, 15, 25)
    a, b = np.floor(i).astype(int), np.ceil(i).astype(int)
    w = (i-a)[None, :, None]
    points = shape.reshape(-1, 124, 2)
    return ((1-w)*points[:, a] + w*points[:, b]).reshape(len(shape), -1)


def constriction(shape):
    # Near-horizontal tongue-root to posterior-wall distance at matched y.
    pts = shape.reshape(-1, 124, 2)
    root = pts[:, 65:80]
    x, y = root.transpose(2, 0, 1)
    back = pts[:, 4:9]
    gaps = np.full_like(x, 8.)
    for i in range(4):
        x0, y0 = back[:, i:i+1].transpose(2, 0, 1)
        dx, dy = (back[:, i+1:i+2] - back[:, i:i+1]).transpose(2, 0, 1)
        t = (y-y0)/dy
        gaps = np.where((t >= 0) & (t <= 1), x-x0-t*dx, gaps)
    return gaps.min(1)


def pack(values):
    return base64.b64encode(np.asarray(values, dtype='<f2').tobytes()).decode('ascii')


def fit(directory, batches, dest, epochs):
    torch.set_num_threads(1)
    torch.manual_seed(96)
    x, shape, controls = dataset(directory, batches)
    test = len(shape)//16
    train = slice(test, None)
    center = shape[train].mean(0)
    axes = pca(shape[train]-center, 20)
    palates = velum(shape)
    soft = pca(palates[train], 1)
    pc1 = palates @ soft
    if np.corrcoef(pc1[train, 0], controls[train, 0])[0, 1] < 0:
        pc1 *= -1
        soft *= -1
    tv = np.column_stack([controls, pc1, shape[:, 33]-shape[:, 1], constriction(shape)])
    m = tv.shape[1]
    y = np.column_stack([tv, (shape-center) @ axes]).astype('f')
    assert np.isfinite(x).all() and np.isfinite(y).all()
    mx, sx = x[:, train].mean((0, 1)), x[:, train].std((0, 1)).clip(.0001)
    my, sy = y[train].mean(0), y[train].std(0).clip(.0001)
    inputs = torch.tensor(((x-mx)/sx).clip(-5, 5))
    targets = torch.tensor((y-my)/sy)
    # Differentiable forward surrogate. Predict clean linear cepstra from
    # contours, source controls and F0. It is frozen during the inverse fit,
    # so a geometrically close but acoustically different pose costs extra.
    decoder = nn.Sequential(nn.Linear(y.shape[1]+1, 96), nn.SiLU(),
                            nn.Linear(96, 96), nn.SiLU(), nn.Linear(96, 30))
    opt = torch.optim.AdamW(decoder.parameters(), lr=.003)
    for _ in range(32):
        for idx in (torch.randperm(len(y)-test) + test).split(256):
            xhat = decoder(torch.cat([targets[idx], inputs[0, idx, :1]], 1))
            loss = (xhat-inputs[0, idx, 1:31]).square().mean()
            opt.zero_grad()
            loss.backward()
            opt.step()
    decoder.requires_grad_(False)
    models, results = [], []
    # MSE on the contour basis in physical units, plus standardized control
    # losses. A second head models residual variance for each variable.
    weights = torch.tensor(sy[m:]**2)
    weights = 3*weights/weights.sum() + .04
    for seed in [41, 73, 227]:
        torch.manual_seed(seed)
        net = nn.Sequential(nn.Linear(x.shape[-1], 128), nn.SiLU(), nn.Dropout(.08),
                            nn.Linear(128, 96), nn.SiLU(), nn.Dropout(.06),
                            nn.Linear(96, 72), nn.SiLU(), nn.Linear(72, y.shape[1]+m))
        opt = torch.optim.AdamW(net.parameters(), lr=.003)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, epochs, eta_min=.00015)
        for epoch in range(epochs):
            for idx in (torch.randperm(len(y)-test) + test).split(256):
                pred = net(inputs[torch.randint(2, idx.shape), idx])
                error = (pred[:, :-m] - targets[idx]).square()
                var = pred[:, -m:].clamp(-4, 2)
                nll = error[:, :m].detach() * (-var).exp() + var
                loss = (error[:, :m] + .15*nll).sum(1) + error[:, m:] @ weights
                recon = decoder(torch.cat([pred[:, :-m], inputs[0, idx, :1]], 1))
                loss += (recon-inputs[0, idx, 1:31]).square().mean(1)
                opt.zero_grad()
                loss.mean().backward()
                opt.step()
            sched.step()
        net.eval()
        with torch.no_grad():
            results.append(net(inputs[0, :test]).numpy())
        models.append([pack(np.column_stack([l.weight.detach(), l.bias.detach()]))
                       for l in net if isinstance(l, nn.Linear)])
        print("trained", seed, flush=True)
    r = np.mean(results, axis=0)[:, :-m]*sy+my
    reconstructed = r[:, m:] @ axes.T + center
    print("test", test, "control correlations",
          [round(float(np.corrcoef(r[:, i], tv[:test, i])[0, 1]), 3) for i in range(m)])
    print("MAE", np.mean(abs(r[:, :m]-tv[:test]), axis=0))
    print("contour RMSE mm", np.sqrt(np.mean((reconstructed-shape[:test])**2))*10)
    dest.write_text(json.dumps(dict(
        count=len(y), inputs=len(mx), layers=[128, 96, 72, y.shape[1]+m],
        means=pack(mx), scales=pack(sx), target=pack(my), spread=pack(sy),
        center=pack(center), axes=pack(axes), soft=pack(soft), models=models
    ), separators=(',', ':')) + '\n')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('directory', type=Path)
    ap.add_argument('dest', type=Path)
    ap.add_argument('--batches', type=int, default=384)
    ap.add_argument('--epochs', type=int, default=65)
    args = ap.parse_args()
    fit(args.directory, args.batches, args.dest, args.epochs)
