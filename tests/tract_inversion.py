"""Replay controlled JD3 utterances through the shipped, quantized TS path."""
import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
import vocaltractlab_cython as vtl

# One row per independent utterance, with known F0. Live gating, time
# smoothing and optional TT2 are tested separately in tests/tract.py.
RUN = """
import {readFileSync} from 'node:fs'
import {analyze} from './src/tract/estimate.ts'
import {landmarks} from './src/tract/inversion.ts'
const bytes=readFileSync(0)
const x=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
let records=[]
for(let i=0;i<x.length;i+=3073) {
  const m=analyze(x,i+3072,x[i+3072])
  if(!m || m.strength<.12){records.push(null);continue}
  records.push([...m.shape, m.motion.port,m.motion.gap,m.motion.duty,m.motion.area,
      m.motion.rest,landmarks(m.shape).width])
}
console.log(JSON.stringify(records))
"""


def predict(audio, hz):
    rows = np.column_stack([audio, hz]).astype('<f4')
    data = subprocess.run(
        ['node', '--input-type=module', '-e', RUN],
        input=rows.tobytes(), stdout=subprocess.PIPE, check=True)
    return json.loads(data.stdout)


def controlled(sustained):
    vtl.calculate_tongueroot_automatically(True)
    cases, signals = [], []
    for vowel in "aiu":
        for key, levels in [('HY', [-5.25, -4.75, -4.25]),
                            ('VO', [-.1, .3, .6]), ('VS', [1., .5, 0.]),
                            ('gap', [-.025, .01, .07])]:
            for level in levels:
                tract = vtl.get_shape(vowel, 'tract')
                source = vtl.get_shape('modal', 'glottis')
                source[0] = 160
                if key == 'gap':
                    source[2:5] = level, level+.01, max(0., level*1.8)
                else:
                    tract[{'HY': 1, 'VS': 6, 'VO': 7}[key]] = level
                count, n = (200, 220) if sustained else (2, 4700)
                pcm = vtl.synth_block(np.tile(tract, (count, 1)), np.tile(source, (count, 1)), state_samples=n)
                if sustained:
                    pcm = pcm * (.5 / np.max(abs(pcm)))
                    signals.extend(pcm[end-3072:end] for end in range(28665, 33076, 441))
                else:
                    signals.append(pcm[n-3072:n])
                cases.append((vowel, key, level, *vtl.get_outlines(tract)['upper'][[0, 9], 1]))
    result = predict(signals, np.full(len(signals), 160))
    assert all(result), "Unrecognized controlled vowel"
    if sustained:
        result = np.median(np.asarray(result).reshape(len(cases), 11, -1), axis=1)
    print("vowel variable   glottis and velum tip changes (mm)  |  estimated changes (mm)  port and gap changes")
    for i in range(0, len(cases), 3):
        v, key = cases[i][:2]
        truth = np.subtract(cases[i+2][3:], cases[i][3:])*10
        delta = np.subtract(result[i+2], result[i])
        print(v, key, truth.round(2), delta[[1, 19]].round(3)*10, delta[248:250].round(3))
        if key == "HY":
            assert delta[1] > .35
        if key == "VO":
            assert delta[248] > .2 and delta[19] < -.15 and abs(delta[1]) < .3
        if key == "gap":
            assert delta[249] > .1


def width(shape):
    # Compare the projected minimum clearance against the unprojected JD3
    # contours. Interpolate the wall at tongue-root heights in the same plane.
    points = shape.reshape(124, 2)
    wall = points[4:9]
    root = points[65:80]
    x = np.interp(root[:, 1], wall[:, 1], wall[:, 0], left=-np.inf, right=-np.inf)
    return (root[:, 0] - x).min()


def held_out(directory):
    count = json.loads(Path('src/tract/acoustics.json').read_text())['count']
    labels, estimates = [], []
    for i in range(count//1024):
        with np.load(directory / f'{i:04d}.npz') as batch:
            shape = batch['shape']
            labels.extend(np.column_stack([shape, batch['controls'][:, :5], list(map(width, shape))]))
            estimates.extend(predict(batch['audio'], batch['pitch']))
    valid = np.array([x is not None for x in estimates])
    truth = np.array(labels)[valid]
    output = np.array([row for row in estimates if row])
    print("Estimated / total", len(output), len(labels))
    assert len(output) > .8 * len(labels)
    assert np.isfinite(output).all() and np.isfinite(truth).all()
    rmse = 10*np.sqrt(np.mean((truth[:, :248] - output[:, :248])**2))
    print("Contour RMSE mm", rmse)
    assert rmse < 2
    for k, col in [('vertical glottis', 1), ('velar tip', 19), ('port', 248),
                   ('area floor ratio', 249), ('duty', 250), ('peak area', 251),
                   ('rest displacement', 252), ('pharynx width', 253)]:
        r = np.corrcoef(output[:, col], truth[:, col])[0, 1]
        print(k, 'MAE', np.mean(abs(output[:, col]-truth[:, col])), 'r', r)
        assert r > .8, k


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--held-out', type=Path)
    args.add_argument('--sustained', action='store_true', help='Compare 11 windows at 650–750 ms per pose')
    opt = args.parse_args()
    if opt.held_out:
        held_out(opt.held_out)
    controlled(opt.sustained)
