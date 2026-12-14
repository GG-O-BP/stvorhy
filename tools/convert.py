"""Rebuild the local inference assets from the sources listed in MODELS.md."""

import sys
from pathlib import Path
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
