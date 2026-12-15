"""Build offline singing models from pinned downloads. See MODELS.md for inputs."""

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import onnx
from onnx import TensorProto as T
from onnx import helper as h
from onnx import numpy_helper as nh


def checked(path, digest):
    with path.open("rb") as data:
        if hashlib.file_digest(data, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected source model: {path}")
    return path


def pack(model, name, dest):
    """Store symmetric weight scales per output channel. Keep spectra in FP32."""
    g = model.graph
    japanese = name == "romaji"
    tensors = []
    dequantize = []
    matrix = {n.input[1] for n in g.node if n.op_type == "MatMul"}
    weights = {}
    for t in g.initializer:
        if t.data_type != T.FLOAT16:
            tensors.append(t)
            continue
        a = nh.to_array(t).astype(np.float32)
        if a.ndim < 2 or a.size < 16384:
            tensors.append(nh.from_array(a, t.name))
            continue
        axis = 1 if t.name in matrix or ".conv1.0.weight" in t.name else 0
        axes = tuple(i for i in range(a.ndim) if i != axis)
        scale = np.maximum(
            np.abs(a).max(axis=axes, keepdims=True) / 127, np.float32(1e-12)
        )
        quantized = np.rint(a / scale).astype(np.int8)
        w, s, z = (t.name + x for x in (".int8", ".scale", ".zero"))
        dynamic = japanese and t.name in matrix
        tensors += [
            nh.from_array(quantized, w),
            nh.from_array(scale.ravel(), s),
            nh.from_array(
                np.zeros((), np.int8) if dynamic else np.zeros(scale.size, np.int8), z
            ),
        ]
        if dynamic:
            weights[t.name] = (w, s, z)
        else:
            dequantize.append(
                h.make_node("DequantizeLinear", [w, s, z], [t.name], axis=axis)
            )
    del g.initializer[:]
    g.initializer.extend(tensors)
    ops = dequantize
    for n in g.node:
        if japanese:
            if n.op_type == "ArgMax":
                # Expose evidence for label decoding rather than only top-1 indices.
                g.output[0].CopyFrom(
                    h.make_tensor_value_info(
                        "logits", T.FLOAT, ["batch_size", "num_frames", 161]
                    )
                )
                ops.append(h.make_node("Identity", [n.input[0]], ["logits"]))
                continue
            if n.op_type == "MatMul" and n.input[1] in weights:
                w, s, z = weights[n.input[1]]
                y = n.output[0]
                q, a, b, prod, fp, scale_name = (
                    y + end for end in (".q", ".a", ".b", ".prod", ".fp", ".scale")
                )
                ops += [
                    h.make_node("DynamicQuantizeLinear", [n.input[0]], [q, a, b]),
                    h.make_node("MatMulInteger", [q, w, b, z], [prod]),
                    h.make_node("Cast", [prod], [fp], to=T.FLOAT),
                    h.make_node("Mul", [a, s], [scale_name]),
                    h.make_node("Mul", [scale_name, fp], [y]),
                ]
                continue
            for attr in n.attribute:
                if attr.name == "to" and attr.i == T.FLOAT16:
                    attr.i = T.FLOAT
                if attr.t.data_type == T.FLOAT16:
                    attr.t.CopyFrom(
                        nh.from_array(nh.to_array(attr.t).astype(np.float32))
                    )
        ops.append(n)
    del g.value_info[:]
    del g.node[:]
    g.node.extend(ops)
    model.doc_string = f"Stvorhy conversion of {name} for WASM. Int8 weights, FP32 signals. See THIRD-PARTY.txt."
    onnx.checker.check_model(model)
    path = dest / f"{name}.onnx"
    onnx.save(model, path)
    print(path, path.stat().st_size)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("inputs", type=Path)
    p.add_argument("--dest", type=Path, default=Path("public/models"))
    args = p.parse_args()
    args.dest.mkdir(exist_ok=True, parents=True)
    rmvpe = checked(
        args.inputs / "rmvpe.onnx",
        "648e1a7bf3795f39498841d35c2a100ab4997c045e7d5ed555b02aef0f3dfa32",
    )
    pack(onnx.load(rmvpe), "rmvpe", args.dest)
    ja = checked(
        args.inputs / "model_onnx.zip",
        "8aa7e5c6f66cbe00018a33717531bd7f14e096fb6a7f0fcaf4e7c21623e62166",
    )
    with ZipFile(ja) as z:
        vocab = json.loads(z.read("phoneme_vocab.json"))
        assert sorted(vocab.values()) == list(range(161)) and vocab["<blank>"] == 0
        (args.dest / "romaji.txt").write_text(
            "".join(f"{k} {vocab[k]}\n" for k in sorted(vocab, key=vocab.get))
        )
        pack(onnx.load_model_from_string(z.read("model.onnx")), "romaji", args.dest)


if __name__ == "__main__":
    main()
