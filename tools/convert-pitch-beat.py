"""Export TorchFCPE 0.0.4 and Beat This! Live Zero for local inference.
PYTHONPATH=.../beat_this_live python tools/convert-pitch-beat.py beat_this_live_zero.ckpt
Torch 2.8 CPU, onnx 1.24, onnxruntime, numpy, torchfcpe, beat_this_live
353065f154b50442b1bddfa5c020a40f0e64c564. No audio files are used.
"""

import hashlib
from pathlib import Path
import sys
import torch
import torchfcpe
import numpy as np
import onnxruntime as ort

torch.set_num_threads(4)
torch.manual_seed(17)
output = Path("public/models")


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
    export(
        Live(Path(sys.argv[1])), torch.rand(1, 128, 128), "beat-live", ["beat", "bar"]
    )
    export(Pitch(), torch.rand(1, 512, 513), "fcpe", ["scores"])
