"""Convert *local* M0TET (PQ-STFT) and VESPA checkpoints for private, noncommercial use.
No network access. See docs/ensemble-models.md for pinned upstream revisions.
"""

import argparse
import hashlib
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import onnxruntime as ort
import torch
from vespa import VESPA


class Transcriber(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, x):
        data = self.model(x, return_encoded=True)
        return (
            data["pitch_logits"],
            data["voicing_logits"].sigmoid(),
            data["encoded"],
            data["timbre_emb"],
        )


def convert(model, inputs, axes, dest, names, outputs):
    model.eval()
    torch.onnx.export(
        model,
        inputs,
        str(dest),
        input_names=names,
        output_names=outputs,
        dynamic_axes=axes,
        opset_version=18,
        dynamo=False,
        external_data=False,
    )
    session = ort.InferenceSession(str(dest), providers=["CPUExecutionProvider"])
    for count in [64, 211]:
        args = [a.narrow(2 if len(a.shape) == 4 else 1, 0, count) for a in inputs]
        r = session.run(None, dict(zip(names, [x.numpy() for x in args])))
        expected = model(*args)
        for name, x, y in zip(
            outputs, r, expected if isinstance(expected, tuple) else (expected,)
        ):
            delta = float(np.max(np.abs(x - y.numpy())))
            print(dest.name, name, count, delta, flush=True)
            if not np.isfinite(delta) or delta > 0.004:
                raise ValueError("ONNX parity check failed")


@torch.no_grad()
def build(root, output):
    if (
        not (root / "vespa/head/model.safetensors").is_file()
        or not (root / "m0tet/model.safetensors").is_file()
    ):
        raise ValueError("Local VESPA and M0TET checkpoints are required")
    sources = {
        "m0tet/model.safetensors": "11146077de012b896a43271985dc4309cd9df83a52d54b881bcd1b8b4cf38399",
        "m0tet/train_config.yaml": "c1f9832b4437e33cdcd6607b92dcb27719b6dacfe71fa3222e8f55d7545b245c",
        "vespa/head/config.json": "6a6411881ca5ca32d7630d5c613143d3dd718cc8fe401a1698d7cd625e162487",
        "vespa/head/model.safetensors": "c1b072d17a844e51edc7e0d55f0f7493a5e6c3bc32634c3b8fb9b56865e91fc6",
    }
    for name, digest in sources.items():
        with (root / name).open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError("Unexpected checkpoint version: " + name)
    torch.manual_seed(42)
    torch.set_num_threads(3)
    m = VESPA.from_pretrained(
        str(root / "vespa"), transcriber=str(root / "m0tet"), device="cpu"
    )
    with TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        features = m.feat(torch.randn(1, 256 * 256) * 0.05)
        convert(
            Transcriber(m.transcriber),
            (features,),
            {
                k: {2 if k == "features" else 1: "time"}
                for k in ["features", "pitch", "voiced", "encoded", "timbre"]
            },
            tmp / "m0tet.onnx",
            ["features"],
            ["pitch", "voiced", "encoded", "timbre"],
        )
        convert(
            m.head,
            (torch.randn(1, 257, 256), torch.rand(1, 5, 257, 1025)),
            {"encoded": {1: "time"}, "prior": {2: "time"}, "mask": {2: "time"}},
            tmp / "vespa.onnx",
            ["encoded", "prior"],
            ["mask"],
        )
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_STORED) as z:
            for name in ["m0tet.onnx", "vespa.onnx"]:
                z.write(tmp / name, name)
            z.writestr(
                "NOTICE.txt",
                """ONNX conversion of the M0TET PQ-STFT and VESPA weights. CC BY-NC 4.0.
https://creativecommons.org/licenses/by-nc/4.0/
M0TET, Junyoung Koh and Hao-Wen Dong. https://huggingface.co/solbon1212/m0tet
VESPA, Junyoung Koh, Jungwoo Kim, Thomas Sesmat, Zeynel Tok and Carl S. Kim.
https://huggingface.co/solbon1212/vespa
Converted from safetensors, restructured for on-device inference. No endorsement.
""",
            )
    print(output, hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("weights", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.weights, args.output)
