"""One song per process. Planar little-endian float32 in, mono tracks out."""

import os
import subprocess
from pathlib import Path
import sys

# Download only model files requested by the official separator on a Pod.
REVISION = "ae009a93ae9a4eeecc05568b55ce9f13056ca335"
SOURCE = (
    "https://github.com/facebookresearch/stem-fission/archive/"
    "68b464ecb92f6d6b60747e52a46279b77e401db5.zip"
    "#sha256=41060c5819aa4d823958127f5e4199b481ca1b079464b0426414fd2e270dc78a"
)
LIMIT = 512 * 1024 * 1024
CHUNK = 4 * 1024 * 1024
EFFORTS = ("medium", "high", "highest")
# One source of truth for the offline installer and the self-contained Pod.
VOCAL_MODELS = {
    "gabox": (
        "https://huggingface.co/GaboxR67/Mel_Band_Roformer_Karaoke_Inst_HY/resolve/"
        "170851d4d444943fc82eae30ca18d5f66ee89721/",
        "Mel-RoFormer_Inst_Karaoke_HY_gabox_aufr33.ckpt",
        "a1fb801f4de8a96eb7d9ff075683312201c08994f2ecc249a6a389171ab7545b",
    ),
    "deeffect": (
        "https://huggingface.co/gilliaan/Stem-Separation-Models/resolve/"
        "62fe7d8e363e7285d1d24aaaab87351ebc566bae/DeEffect/BandSplitRoformer/",
        "gilliaan_bsroformer_deeffect_v1beta.ckpt",
        "c18a1bcb951257166cef8ab2455cd15b53961836f29b5ddae632846ec6800b5e",
    ),
}


def vocal_weights(name, weights):
    import hashlib

    import torch

    base, file, digest = VOCAL_MODELS[name]
    path = (weights or Path.cwd()) / file
    if weights is None and not path.exists():
        torch.hub.download_url_to_file(base + file, path, hash_prefix=digest, progress=False)
    else:
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError(file)
    return torch.load(path, map_location="cpu", weights_only=True)


def roformer(state, device, mel):
    """Stereo inference for the two pinned MSST checkpoints, using only PyTorch."""
    import torch
    import torch.nn.functional as F

    # Each frequency bin has L/R real and imaginary components. The 60
    # Slaney triangles overlap, while DeEffect uses 62 disjoint bands.
    bands = 60 if mel else 62
    widths = [state[f"band_split.to_features.{i}.0.gamma"].numel() // 4 for i in range(bands)]
    index = None
    if mel:
        import torchaudio

        bank = torchaudio.functional.melscale_fbanks(
            1025, 0, 22050, bands, 44100, mel_scale="slaney"
        ).T
        bank[0, 0] = bank[-1, -1] = 1
        if (bank > 0).sum(1).tolist() != widths:
            raise ValueError("Gabox mel bands")
        index = bank.nonzero()[:, 1].to(device)
        counts = (bank > 0).sum(0).to(device)[:, None, None]
    weights = {key: value.to(device) for key, value in state.items()}
    stft = dict(n_fft=2048, hop_length=441 if mel else 512, normalized=mel,
                window=torch.hann_window(2048, device=device))

    def norm(x, key):
        return F.normalize(x, dim=-1) * (x.size(-1) ** 0.5) * weights[key + ".gamma"]

    def linear(x, key):
        return F.linear(x, weights[key + ".weight"], weights.get(key + ".bias"))

    def axis(x, prefix):
        attn = prefix + ".layers.0.0."
        ff = prefix + ".layers.0.1.net."
        y = norm(x, attn + "norm")
        q, k, v = linear(y, attn + "to_qkv").view(*x.shape[:2], 3, 8, 64).permute(2, 0, 3, 1, 4)
        phase = torch.outer(torch.arange(x.size(1), device=device), weights[attn + "rotary_embed.freqs"])
        cos, sin = phase.cos(), phase.sin()

        def rotate(t):
            a, b = t[..., ::2], t[..., 1::2]
            return torch.stack((a * cos - b * sin, a * sin + b * cos), -1).flatten(-2)

        values = F.scaled_dot_product_attention(rotate(q), rotate(k), v).transpose(1, 2)
        gates = linear(y, attn + "to_gates").sigmoid().unsqueeze(-1)
        x = x + linear((values * gates).flatten(-2), attn + "to_out.0")
        x = x + linear(F.gelu(linear(norm(x, ff + "0"), ff + "1")), ff + "4")
        return norm(x, prefix + ".norm") if mel else x

    def predict(audio):
        spectrum = torch.stft(audio, return_complex=True, **stft).permute(1, 0, 2)
        selected = spectrum if index is None else spectrum.index_select(0, index)
        features = torch.view_as_real(selected).permute(2, 0, 1, 3).flatten(1)
        x = []
        for i, band in enumerate(features.split([4 * w for w in widths], dim=1)):
            key = f"band_split.to_features.{i}."
            x.append(linear(norm(band, key + "0"), key + "1"))
        x = torch.stack(x, 1)
        for i in range(12):
            x = axis(x.transpose(0, 1), f"layers.{i}.0")
            x = axis(x.transpose(0, 1), f"layers.{i}.1")
        if not mel:
            x = norm(x, "final_norm")
        masks = []
        for i, band in enumerate(x.unbind(1)):
            key = f"mask_estimators.0.to_freqs.{i}.0."
            y = linear(linear(band, key + "0").tanh(), key + "2")
            if mel:
                y = linear(y.tanh(), key + "4")
            masks.append(F.glu(y))
        mask = torch.view_as_complex(torch.cat(masks, 1).view(x.size(0), -1, 2, 2)).permute(1, 2, 0)
        if index is not None:
            mask = torch.zeros_like(spectrum).index_add_(0, index, mask) / counts
        output = spectrum * mask
        output[0] = 0
        return torch.istft(output.transpose(0, 1), length=audio.size(1), **stft)

    return predict


def vocal_pass(name, audio, device, weights):
    import torch
    import torch.nn.functional as F

    # Keep only one network and one stereo window on the accelerator at a time.
    mel = name == "gabox"
    size = 485100 if mel else 882000
    hop = size // 2
    length = audio.size(1)
    if weights is None:
        print("Gabox Karaoke HY" if mel else "gilliaan DeEffect", device, length, flush=True)
    with torch.inference_mode():
        predict = roformer(vocal_weights(name, weights), device, mel)
        result = torch.zeros_like(audio)
        weight = torch.zeros(length)
        ramp = torch.linspace(0, 1, size // 10)
        for start in range(0, length, hop):
            chunk = audio[:, start : start + size]
            n = chunk.size(1)
            pad = size - n
            if pad:
                chunk = F.pad(chunk, (0, pad), mode="reflect" if pad < n else "constant")
            estimate = predict(chunk.to(device)).cpu()[:, :n]
            window = torch.ones(n)
            if start:
                window[:len(ramp)] = ramp
            if start + n < length:
                window[-len(ramp):] = ramp.flip(0)
            result[:, start : start + n] += estimate * window
            weight[start : start + n] += window
            if start + n == length:
                break
        result /= weight
        if not torch.isfinite(result).all():
            raise ValueError(name)
        return result


def probe(torch, device, dtype):
    """Time typical projections and attention, including synchronization."""
    import math
    from time import perf_counter

    # Verify complex transforms as well. A usable matmul backend alone is
    # insufficient for the rotary embeddings and audio front end.
    x = torch.ones((512, 512), device=device, dtype=dtype)
    window = torch.hann_window(1024, device=device)
    audio = torch.ones(44100, device=device)
    spectrum = torch.stft(audio, 1024, window=window, return_complex=True)
    if not torch.isfinite(spectrum).all().item():
        raise RuntimeError("STFT")
    times = []
    for _ in range(4):
        start = perf_counter()
        q = (x @ x).view(1, 8, 512, 64)
        y = torch.nn.functional.scaled_dot_product_attention(q, q, q)
        if not math.isclose(y.float().mean().item(), 512, rel_tol=0.01):
            raise RuntimeError("attention")
        times.append(perf_counter() - start)
    return sorted(times[1:])[1]


def local_devices(torch):
    """Rank available accelerators and the CPU for this process, once per song."""
    candidates = []
    for kind in ("cuda", "xpu", "mps"):
        api = getattr(torch, kind, None)
        try:
            if not api or not api.is_available():
                continue
            for index in range(1 if kind == "mps" else api.device_count()):
                device = f"{kind}:{index}"
                dtype = torch.float32
                if kind == "cuda" and torch.cuda.get_device_capability(index)[0] >= 8:
                    dtype = torch.bfloat16
                candidates.append((device, dtype))
        except (RuntimeError, OSError):
            continue
    scores = []
    for device, dtype in candidates:
        try:
            scores.append((probe(torch, device, dtype), device, dtype))
        except (RuntimeError, OSError, NotImplementedError):
            continue
    # Retain the best CPU thread count even when a faster GPU is available.
    cores = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count()
    limit = min(16, cores or 1)
    cpu = []
    for count in sorted({min(n, limit) for n in (2, 4, 8, limit)}):
        torch.set_num_threads(count)
        cpu.append((probe(torch, "cpu", torch.float32), count))
    elapsed, threads = min(cpu)
    torch.set_num_threads(threads)
    scores.append((elapsed, "cpu", torch.float32))
    return [(device, dtype) for _, device, dtype in sorted(scores)]


def parse(data, remote):
    end = data.find(b"\n", 0, 81)
    if end < 0 or end + 1 >= len(data) or len(data) > LIMIT:
        raise ValueError("input")
    model, effort, tracks, channels, *analysis = data[:end].decode("ascii").split()
    fields = 2 if remote else 0
    options, analysis = analysis[fields:], analysis[:fields]
    if options and (model != "v1-Large" or options not in (["gabox"], ["deeffect"], ["gabox", "deeffect"])):
        raise ValueError("vocal options")
    pcm = memoryview(data)[end + 1 :]
    if (
        model not in ("v1-Small", "v1-Large")
        or effort not in EFFORTS
        or tracks not in ("vocals", "all")
        or channels not in ("1", "2")
        or len(pcm) % (4 * int(channels))
    ):
        raise ValueError("options")
    if len(analysis) != fields:
        raise ValueError("analysis")
    return model, effort, tracks, int(channels), pcm, analysis, options


def separate(data, *, remote=False):
    model, effort, tracks, channels, pcm, _, options = parse(data, remote)
    import torch
    from stem_fission import StemSeparator, models

    torch.set_num_threads(min(8, os.cpu_count() or 1))
    wave = torch.frombuffer(pcm, dtype=torch.float32).view(channels, -1)
    if not torch.isfinite(wave).all():
        raise ValueError("PCM")
    stems = ["vocals"]
    if tracks == "all":
        stems.extend(["drums", "bass", "other"])
    if remote:
        models.WEIGHTS_URL = f"https://huggingface.co/facebook/stem-fission/resolve/{REVISION}"
        weights = None
        devices = [("cuda:0", torch.bfloat16)]
    else:
        weights = Path(os.environ["STVORHY_ENGINES"]) / "weights" / "fission"
        # Never let torch.hub fall through to a download in offline mode.
        spec = models.MODELS[model]
        required = [spec.encoder_weights] + [
            file for names, file in spec.separator_weights.items() if not set(names).isdisjoint(stems)
        ]
        required.extend(VOCAL_MODELS[name][1] for name in options)
        if not all((weights / file).is_file() for file in required):
            raise FileNotFoundError(model)
        devices = local_devices(torch)

    def infer(device, dtype):
        separator = StemSeparator.from_pretrained(
            model,
            quality=effort,
            stems=stems,
            weights_dir=weights,
            device=device,
            dtype=dtype,
        )
        if remote:
            print("Stem Fission", model, effort, stems, torch.cuda.get_device_name(0), flush=True)
        parts = separator.separate(wave, 44100)
        if any(not torch.isfinite(part).all() for part in parts.values()):
            raise RuntimeError("non-finite stems")
        return parts

    for index, (device, dtype) in enumerate(devices):
        try:
            parts = infer(device, dtype)
            lead = parts["vocals"]
            outputs = []
            if tracks == "all":
                outputs.append((parts["drums"] + parts["bass"] + parts["other"]).mean(dim=0))
            del parts
            # Each model consumes stereo. Gabox predicts "other" (the karaoke
            # bed), whereas DeEffect predicts the dry foreground vocal.
            if "gabox" in options:
                bgv = vocal_pass("gabox", lead, device, weights)
                outputs.append(bgv.mean(dim=0))
                lead = lead - bgv
                del bgv
            if "deeffect" in options:
                outputs.append(lead.mean(dim=0))
                lead = vocal_pass("deeffect", lead, device, weights)
            outputs.insert(0, lead.mean(dim=0))
            break
        except (RuntimeError, MemoryError):
            if index + 1 == len(devices):
                raise
            # Restart from the intact mix. No partial audio escapes on OOM.
            import gc

            gc.collect()
    result = torch.stack(outputs)
    if result.shape != (len(outputs), wave.shape[1]) or not torch.isfinite(result).all():
        raise ValueError("output")
    return result.numpy().tobytes()


def process_song(data):
    model, _, tracks, channels, pcm, analysis, options = parse(data, True)
    mode, gate = analysis
    if mode not in ("split", "mftfa", "rmvpe", "fcpe", "swift") or not -160 <= float(gate) <= 0:
        raise ValueError("analysis")

    def run(phase, audio, input_channels):
        command = ["node", "analysis.cjs", phase, mode, str(input_channels), gate]
        try:
            subprocess.run(command, input=audio, check=True)
        except subprocess.CalledProcessError:
            if phase == "after" and mode in ("swift", "split", "mftfa"):
                raise
            # Retry an unavailable CUDA provider in a clean process.
            env = dict(os.environ, STVORHY_POD_CPU="1")
            subprocess.run(command, input=audio, check=True, env=env)

    melody = mode in ("split", "mftfa")
    if melody and model == "v1-Small":
        run("before", pcm, channels)
    stems = separate(data, remote=True)
    import torch

    torch.cuda.empty_cache()
    # Plane 0 is the final mono guide (dry when dereverb was requested).
    guide_bytes = len(pcm) // channels
    if len(stems) != guide_bytes * (1 + (tracks == "all") + len(options)):
        raise ValueError("stem layout")
    guide = memoryview(stems)[:guide_bytes]
    if melody and model == "v1-Large":
        run("melody", guide, 1)
    run("after", guide, 1)
    return stems + Path("analysis.gz").read_bytes()


def install():
    import site
    import tempfile

    import torch

    if not torch.cuda.is_available():
        raise RuntimeError("CUDA")
    os.chdir(tempfile.mkdtemp())
    Path("package.json").write_text('{"private":true}')

    # The image provides torch. PCM bypasses the optional TorchCodec decoder.
    # The CUDA image uses an externally managed Python. Keep the Pod's extra
    # packages in a private directory without modifying the image's torch.
    deps = str(Path.cwd() / "packages")
    pip = [sys.executable, "-m", "pip", "install", "--target", deps, "--no-deps", "--no-cache-dir"]
    subprocess.run(
        pip + ["--index-url", "https://download.pytorch.org/whl/cu128", "torchaudio==2.11.0+cu128"],
        check=True,
    )
    subprocess.run(pip + [SOURCE, "nodejs-wheel==24.14.1", "nodejs-wheel-binaries==24.14.1"], check=True)
    sys.path.insert(0, deps)
    os.environ["PYTHONPATH"] = deps
    os.environ["PATH"] = deps + "/bin:" + os.environ["PATH"]
    subprocess.run(
        ["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts", "onnxruntime-node@1.24.3"],
        check=True,
    )
    subprocess.run(
        ["node", "node_modules/onnxruntime-node/script/install.js"],
        env={**os.environ, "ONNXRUNTIME_NODE_INSTALL": "cuda12"},
        check=True,
    )
    # Share the CUDA runtime and cuDNN provided by the PyTorch container.
    libs = [
        str(lib)
        for root in site.getsitepackages()
        for pattern in ("nvidia/*/lib", "torch/lib")
        for lib in Path(root).glob(pattern)
    ]
    os.environ["LD_LIBRARY_PATH"] = ":".join([*libs, os.environ.get("LD_LIBRARY_PATH", "")])


def serve(token, infer, port=8000, analysis_hash=None):
    import gzip
    from hashlib import sha256
    from hmac import compare_digest
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from threading import Thread
    from time import monotonic

    # A single request handler serializes writes. Inference runs separately
    # so the HTTPS proxy never has to hold a long-running request open.
    data = bytearray()
    state = "setup" if analysis_hash else "ready"
    result = None
    started = None
    last = monotonic()

    def run():
        nonlocal result, state
        try:
            result = infer(data)
            state = "done"
        except Exception:
            import traceback
            traceback.print_exc()
            state = "error"
        finally:
            data.clear()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, body=b""):
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "authorization, content-type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.reply(204)

        def do_GET(self):
            nonlocal last, state, started
            if not compare_digest(self.headers.get("Authorization", ""), "Bearer " + token):
                return self.reply(403)
            last = monotonic()
            if self.path == "/status":
                status = f"done:{len(result)}" if state == "done" else state
                return self.reply(200, status.encode())
            if self.command == "POST":
                if self.path == started:
                    return self.reply(202)
                if self.path == "/analysis" and analysis_hash and state in ("setup", "ready"):
                    size = int(self.headers.get("Content-Length", "0"))
                    if not 0 < size <= 256 * 1024:
                        return self.reply(413)
                    bundle = self.rfile.read(size)
                    # Pin executable content to the original create request.
                    if not compare_digest(sha256(bundle).hexdigest(), analysis_hash):
                        return self.reply(400)
                    Path("analysis.cjs").write_bytes(gzip.decompress(bundle))
                    state = "ready"
                    return self.reply(204)
                if state != "ready":
                    return self.reply(409)
                if self.path.startswith("/input/"):
                    size = int(self.headers.get("Content-Length", "0"))
                    offset = int(self.path.removeprefix("/input/"))
                    if not 0 < size <= CHUNK or not 0 <= offset <= len(data) or offset + size > LIMIT:
                        return self.reply(413)
                    block = self.rfile.read(size)
                    if len(block) != size:
                        return self.reply(400)
                    if offset == len(data):
                        data.extend(block)
                    elif data[offset : offset + size] != block:
                        return self.reply(409)
                    return self.reply(204)
                if data and self.path == f"/run/{len(data)}":
                    started = self.path
                    state = "running"
                    Thread(target=run, daemon=True).start()
                    return self.reply(202)
            if state == "done" and self.path.startswith("/output/"):
                offset = int(self.path.removeprefix("/output/"))
                if 0 <= offset < len(result):
                    return self.reply(200, result[offset : offset + CHUNK])
            self.reply(409)

        do_POST = do_GET

    with HTTPServer(("0.0.0.0", port), Handler) as server:
        server.timeout = 2
        Handler.timeout = 60
        # Runpod terminates the Pod on process exit, including lost clients.
        print("Stvorhy listening on 0.0.0.0:%d" % port, flush=True)
        while monotonic() - last < (60 if state in ("done", "error") else 300):
            server.handle_request()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "pod":
        import signal

        signal.alarm(3600)
        token = os.environ.pop("STVORHY_TOKEN")
        install()
        serve(token, process_song, analysis_hash=sys.argv[2])
    elif sys.argv[1:] == ["local"]:
        out = sys.stdout.buffer
        sys.stdout = sys.stderr
        out.write(separate(bytearray(sys.stdin.buffer.read(LIMIT + 1))))
    else:
        raise SystemExit(2)
