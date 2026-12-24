"""Optional parity check. Pass the verified StemSplitio FP16 file as argv[1].
Use a temporary Python environment with onnx, numpy and onnxruntime installed.
"""
import hashlib
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import numpy as np
import onnx
import onnxruntime as rt

file=Path(sys.argv[1]).resolve()
assert hashlib.sha256(file.read_bytes()).hexdigest()=="7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869"
def js(script,*args):
    subprocess.run(["node","--experimental-strip-types","--input-type=module","-e",
        """import {readFileSync,writeFileSync} from 'node:fs'
        import {instrumentCore,reconstruct} from './src/audio/instrumentCore.ts'
        """+script,*args],check=True)
with TemporaryDirectory() as temp:
    p=Path(temp)
    js("writeFileSync(process.argv[2],instrumentCore(readFileSync(process.argv[1])))",file,p/"core")
    onnx.checker.check_model(str(p/"core"))
    x=(np.sin(np.arange(343980,dtype="float64")*np.pi*220/22050)*.21+.04*np.random.default_rng(301).normal(size=343980)).astype("float32")
    def run(model):
        opts=rt.SessionOptions()
        opts.graph_optimization_level=rt.GraphOptimizationLevel.ORT_DISABLE_ALL
        opts.intra_op_num_threads=4
        opts.enable_mem_pattern=False
        return rt.InferenceSession(str(model),opts,providers=["CPUExecutionProvider"]).run(None,{"mix":np.stack([x,x])[None,:,:]})
    spec,audio=run(p/"core")
    spec.tofile(p/"spec")
    audio.tofile(p/"audio")
    js("""const buf=n=>new Float32Array(readFileSync(process.argv[n]).buffer)
    writeFileSync(process.argv[3],new Uint8Array(reconstruct(buf(1),buf(2)).buffer))""",p/"spec",p/"audio",p/"out")
    ref=run(file)[0]
    delta=np.abs(np.fromfile(p/"out",np.float32).reshape(ref.shape)-ref)
    print("max",delta.max(),"RMS",np.sqrt(np.mean(delta**2)))
    assert delta.max()<0.0001
