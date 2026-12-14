"""Rebuild the local inference assets from the sources listed in MODELS.md."""

import sys
from pathlib import Path
import onnx
import torch

sys.path.insert(0, str(Path.cwd()))
from model import get_model

out = Path(__file__).resolve().parents[1] / "public" / "models"
net = get_model()
net.load_state_dict(
    torch.load("vibrato-v2_2.pt", map_location="cpu", weights_only=True)[
        "model_state_dict"
    ]
)


class Singing(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.net = net

    def forward(self, x):
        y = self.net(x)
        return y["technique_logits"], y["vowel_logits"], y["quality_scores"]


torch.onnx.export(
    Singing().eval(),
    torch.zeros(1, 4000),
    str(out / "vibrato.onnx"),
    input_names=["audio"],
    output_names=["style", "vowel", "quality"],
    opset_version=17,
    dynamo=False,
)
# Both U-Nets are fully convolutional. Shorten time axis for bounded RAM on phones.
for part in ["vocals", "accompaniment"]:
    model = onnx.load(f"sherpa-onnx-spleeter-2stems-fp16/{part}.fp16.onnx")
    for feature in [model.graph.input[0], model.graph.output[0]]:
        feature.type.tensor_type.shape.dim[1].dim_value = 1
        feature.type.tensor_type.shape.dim[2].dim_value = 128
    del model.graph.value_info[:]
    model.graph.node.insert(0, model.graph.node.pop(-2))
    onnx.checker.check_model(model)
    onnx.save(model, out / f"{part}.onnx")
