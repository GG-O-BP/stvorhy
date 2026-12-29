"""Local JD3 training pairs. No speech recordings or network access."""
import argparse
import multiprocessing as mp
from pathlib import Path

import numpy as np
import vocaltractlab_cython as vtl

VOWELS = "aeiouEIOU2y@9Y"
COUNT = 64


def simulate(rng, poses):
    a, b = rng.integers(len(poses), size=2)
    t = rng.uniform(0, 0.48) if rng.random() < 0.48 else 0
    x = (1 - t) * poses[a] + t * poses[b]
    # Vary the larynx, tongue body, velum shape and nasal port separately.
    if rng.random() < 0.83:
        x[1] = rng.uniform(-6, -3.5)
    if rng.random() < 0.65:
        x[6] = rng.random()
    if rng.random() < 0.55:
        x[7] = rng.uniform(0, 1)
    if rng.random() < 0.55:
        x[0] = np.clip(x[0] + rng.normal(0, 0.16), 0, 1)
        x[5] = np.clip(x[5] + rng.normal(0, 0.17), 0.10, 3)
        x[8:10] += rng.normal(0, 0.16, 2)
    g = vtl.get_shape("modal", "glottis")
    g[0] = np.exp(rng.uniform(np.log(76), np.log(540)))
    g[1] = rng.uniform(5500, 12200)
    if rng.random() < 0.8:
        g[2] = rng.uniform(-0.034, 0.09)
        g[3] = g[2] + rng.uniform(-0.006, 0.025)
        g[4] = np.clip(g[2] * 1.4 + rng.normal(0.018, 0.035), 0, 0.2)
        g[5] = rng.uniform(0.8, 1.55)
        g[6] = rng.uniform(0.68, 1)
        g[8] = rng.uniform(-0.18, 0.18)
        g[10] = rng.uniform(-23, -6)
    g[9] = rng.uniform(0, 32)
    # Two identical states give one sustained interval plus the API's trailing pad.
    n = 4700
    y = vtl.synth_block(np.tile(x, (2, 1)), np.tile(g, (2, 1)), state_samples=n)
    audio = y[n - 3072:n]
    paths = vtl.get_outlines(x)
    lips = [vtl.get_surface_vertices(x, i)[:, 4, 2:0:-1] for i in (4, 5)]
    shape = np.concatenate([paths[k] for k in ("upper", "lower", "tongue", "epiglottis")] + lips)
    # Sample one geometric cycle at a nominal pressure difference. These
    # are simulation targets, not area measurements from a laryngoscope.
    vtl.glottis_reset_motion()
    p = g[1] * np.array([1., .5, .25, 0.])
    cycle = np.stack([
        vtl.glottis_inc_time(1 / (64 * g[0]), p, g)["tube_areas"]
        for _ in range(128)
    ])[-64:].min(axis=1)
    amplitude = max(1e-5, cycle.max())
    floor = cycle.min() / amplitude
    duty = np.mean(cycle > cycle.min() + 0.1 * np.ptp(cycle))
    targets = [max(0, x[7]), floor, duty, amplitude, g[2], x[6]]
    return audio, g[0], shape.ravel(), targets


def batch(task):
    dest, index = task
    filename = dest / f"{index:04d}.npz"
    if filename.exists():
        return
    vtl.calculate_tongueroot_automatically(True)
    poses = [vtl.get_shape(k, "tract") for k in VOWELS]
    rows = [simulate(np.random.default_rng(3100000 + index * COUNT + i), poses)
            for i in range(COUNT)]
    partial = filename.with_suffix('.partial.npz')
    np.savez(partial, **{key: np.array(data, dtype=np.float32)
             for key, data in zip(("audio", "pitch", "shape", "controls"), zip(*rows))})
    partial.replace(filename)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("directory", type=Path)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--batches", type=int, default=384)
    args = ap.parse_args()
    args.directory.mkdir(exist_ok=True, parents=True)
    with mp.get_context("spawn").Pool(args.workers) as pool:
        for i, _ in enumerate(pool.imap_unordered(batch, [(args.directory, i) for i in range(args.batches)])):
            if i % 8 == 7:
                print(i + 1, "batches", flush=True)
