"""Replay the 107 measured AIR responses of OpenSLR 28, using only a local archive."""

import argparse
import io
import json
import subprocess
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import fftconvolve, resample_poly

parser = argparse.ArgumentParser()
parser.add_argument(
    "archive", type=Path, help="Path to rirs_noises.zip from OpenSLR 28"
)
args = parser.parse_args()
node = ["node", "--experimental-strip-types", "--input-type=module", "-e"]
probe = np.frombuffer(
    subprocess.check_output(
        [
            *node,
            """
      import {probe} from './src/coach/calibration.ts'
      process.stdout.write(Buffer.from(probe().backing.buffer))
    """,
        ]
    ),
    dtype=np.float32,
)
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(args.archive) as archive:
    names = sorted(
        n
        for n in archive.namelist()
        if n.startswith("RIRS_NOISES/real_rirs_isotropic_noises/air_type1_air_")
        and n.endswith(".wav")
    )
    assert len(names) == 107
    batch = Path(tmp) / "probes.f32"
    with batch.open("wb") as out:
        for name in names:
            sample_rate, h = read(io.BytesIO(archive.read(name)))
            if h.ndim > 1:
                h = h[:, 0]
            ir = resample_poly(h.astype(float), 44100, sample_rate)
            # Drop leading padding before both passes. The known target is
            # the difference between passes, not an absolute acoustic delay.
            onset = np.nonzero(abs(ir) > 0.1 * np.max(abs(ir)))[0][0]
            wet = fftconvolve(probe, ir[onset:])[: len(probe)]
            (wet * 0.35 / max(abs(wet))).astype(np.float32).tofile(out)
    results = json.loads(
        subprocess.check_output(
            [
                *node,
                """
      import {probe,measureDelay} from './src/coach/calibration.ts'
      import {readFileSync} from 'node:fs'
      const n=probe().backing.length
      const bytes=readFileSync(process.argv[1])
      const data=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
      const rows=[]
      for(let i=0;i<data.length;i+=n){
        const a=data.subarray(i,i+n), b=new Float32Array(n)
        b.set(a.subarray(0,n-3528).map(v=>-.4*v),3528)
        const x=measureDelay(a,0), y=measureDelay(b,0)
        rows.push(x.reason ?? y.reason ?? (y.delay-x.delay))
      }
      console.log(JSON.stringify(rows))
    """,
                batch,
            ]
        )
    )
    print("Measured AIR responses, relative shift (ms) or withheld", Counter(results))
    for name, result in zip(names, results, strict=True):
        if result != 80:
            print(name, result)
    assert results.count(80) >= 100 and set(results) <= {80, "missing", "unstable"}
