"""Export TorchFCPE 0.0.4 and Beat This! Live Zero for local inference.
PYTHONPATH=.../beat_this_live python tools/convert-pitch-beat.py beat_this_live_zero.ckpt
Torch 2.16 CPU, onnx 1.24, onnxruntime, numpy, torchfcpe, beat_this_live
353065f154b50442b1bddfa5c020a40f0e64c564. No audio files are used.
"""

import argparse
import hashlib
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torchfcpe

torch.set_num_threads(4)
torch.manual_seed(17)


def export(module, x, name, labels):
    path = output / (name + ".onnx")
    with torch.inference_mode():
        module.eval()
        expected = module(x)
        torch.onnx.export(
            module,
            (x,),
            path,
            input_names=["features"],
            output_names=labels,
            opset_version=18,
            dynamo=False,
        )
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    result = session.run(None, {"features": x.numpy()})
    for a, b in zip(
        result, expected if isinstance(expected, tuple) else (expected,), strict=True
    ):
        np.testing.assert_allclose(a, b.numpy(), atol=1e-4, rtol=1e-4)
    if args.compare:
        original = onnx.load(args.compare / path.name)
        graph = onnx.load(path)
        if original.graph != graph.graph or original.opset_import != graph.opset_import:
            raise ValueError(f"ONNX graph or opset changed for {name}")
    print(hashlib.sha256(path.read_bytes()).hexdigest(), path)


class Pitch(torch.nn.Module):
    def __init__(self):
        super().__init__()
        fcpe = torchfcpe.spawn_bundled_infer_model("cpu")
        self.model = fcpe.model
        self.register_buffer(
            "basis", fcpe.wav2mel.mel_extractor.mel_basis.T.contiguous()
        )

    def forward(self, magnitude):
        return self.model(torch.log((magnitude @ self.basis).clamp(min=1e-5)))


class Live(torch.nn.Module):
    def __init__(self, checkpoint):
        super().__init__()
        from beat_this.inference import load_model
        from beat_this.model.roformer import Attend

        assert (
            hashlib.sha256(checkpoint.read_bytes()).hexdigest()
            == "f95ddc8ce271dee67b1e14a883326017dbee95ef270ffb944a2af02733ab2ccd"
        )
        self.model = load_model(str(checkpoint))
        for layer in self.model.modules():
            # A 128-frame segment fits entirely within Live Zero's 256-frame
            # causal attention span. Export equivalent masked SDPA on CPU.
            if isinstance(layer, Attend) and layer.sw_attention_window_size > 0:
                assert layer.sw_attention_window_size >= 128
                layer.sw_attention_window_size = 0
                layer.causal_transformer = True

    def forward(self, mel):
        out = self.model(mel)
        return out["beat"], out["downbeat"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--dest", type=Path, default=Path("public/models"))
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    output = args.dest
    if args.compare and args.compare.resolve() == output.resolve():
        parser.error("Choose a separate --dest for graph comparison")
    output.mkdir(parents=True, exist_ok=True)
    export(Live(args.checkpoint), torch.rand(1, 128, 128), "beat-live", ["beat", "bar"])
    export(Pitch(), torch.rand(1, 512, 513), "fcpe", ["scores"])
