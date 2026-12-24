"""Local ORT CPU variants. Transient graphs only, never replace a shipped model."""

import argparse
import json
import tempfile
from pathlib import Path
from time import perf_counter_ns, process_time_ns

import numpy as np
import onnx
import onnxruntime as ort
from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.transformers.float16 import convert_float_to_float16


def session(path):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def feature(inp):
    # Same dimensions, f0 limits and non-constant signal as ort_bench.py.
    dims = {"samples": 16000, "frames": 128, "T": 128, "num_samples": 16000}
    shape = tuple(n if isinstance(n, int) else dims.get(n, 1) for n in inp.shape)
    if inp.type == "tensor(int64)":
        return np.full(shape, 0 if inp.name == "y" else 128, dtype=np.int64)
    if inp.name in ("fmin", "fmax"):
        return np.full(
            shape, 46.875 if inp.name == "fmin" else 2093.75, dtype=np.float32
        )
    values = np.sin(np.arange(np.prod(shape, dtype=int)) * 0.08639) * 0.25
    return values.reshape(shape).astype(np.float32)


def measure(name, count):
    original = Path("public/models") / (name + ".onnx")
    if original.parent != Path("public/models") or not original.is_file():
        raise ValueError(name)
    with tempfile.TemporaryDirectory() as temp:
        reference = None
        for kind in ("original", "fp16", "int8"):
            record = {"model": name, "variant": kind, "runtime": ort.__version__}
            try:
                dest = Path(temp) / (kind + ".onnx")
                if kind == "fp16":
                    graph = convert_float_to_float16(
                        onnx.load(original), keep_io_types=True
                    )
                    onnx.save(graph, dest)
                    del graph
                elif kind == "int8":
                    quantize_dynamic(
                        original,
                        dest,
                        op_types_to_quantize=["MatMul", "Gemm"],
                        per_channel=True,
                        weight_type=QuantType.QInt8,
                    )
                else:
                    dest = original
                record["bytes"] = dest.stat().st_size
                start = perf_counter_ns()
                model = session(dest)
                record["init"] = (perf_counter_ns() - start) / 1e6
                if reference is None:
                    feeds = {inp.name: feature(inp) for inp in model.get_inputs()}
                wall, cpu = [], []
                for _ in range(count + 1):
                    start, proc = perf_counter_ns(), process_time_ns()
                    outputs = model.run(None, feeds)
                    cpu.append((process_time_ns() - proc) / 1e6)
                    wall.append((perf_counter_ns() - start) / 1e6)
                result = np.concatenate(
                    [x.reshape(-1).astype(np.float64) for x in outputs]
                )
                if not np.isfinite(result).all():
                    raise ValueError("Non-finite output")
                if reference is None:
                    reference = result
                delta = np.abs(result - reference)
                record.update(
                    wall=wall,
                    cpu=cpu,
                    maximum=float(delta.max()),
                    mae=float(delta.mean()),
                )
                del model
            except Exception as exc:
                if kind == "original":
                    raise
                record["error"] = str(exc).splitlines()[0][:170]
            print(json.dumps(record), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument(
        "models", nargs="*", default=["timbre", "swift-f0", "beat-live", "fcpe"]
    )
    args = parser.parse_args()
    for model_name in args.models:
        measure(model_name, args.runs)
