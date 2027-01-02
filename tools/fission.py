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
    "unmixx": (
        "https://raw.githubusercontent.com/jihoojung0106/unmixx/"
        "8e750521b5942f4717656cac86a23cf0bd90dea5/ckpt/",
        "best.ckpt",
        "edd8bd0782f85ebb8a6b26bec47808b3130d15c2ccd49c741d2ff5983cb6c359",
    ),
}


def download_weight(url, path, digest):
    """Retry interrupted transfers and publish only a verified, complete file."""
    from hashlib import sha256
    from http.client import HTTPException
    from time import sleep
    from urllib.error import HTTPError
    from urllib.request import Request, urlopen

    part = path.with_suffix(path.suffix + ".partial")
    size = 0
    checksum = sha256()
    for attempt in range(4):
        if attempt:
            sleep(2 ** (attempt - 1))
        request = Request(url, headers={"User-Agent": "torch.hub"})
        if size:
            request.add_header("Range", f"bytes={size}-")
        try:
            with urlopen(request, timeout=45) as response:
                if response.status == 206:
                    if not response.headers.get("Content-Range", "").startswith(f"bytes {size}-"):
                        raise ValueError("invalid range")
                else:
                    # Some redirects and mirrors ignore Range and restart at byte zero.
                    size, checksum = 0, sha256()
                expected = size + int(response.headers.get("Content-Length", 0))
                with part.open("ab" if size else "wb") as stream:
                    while block := response.read(1024 * 1024):
                        stream.write(block)
                        checksum.update(block)
                        size += len(block)
                if size < expected:
                    raise ConnectionError("connection reset")
                if not checksum.hexdigest().startswith(digest):
                    raise ValueError("hash mismatch")
                part.replace(path)
                return
        except (HTTPException, OSError) as error:
            if isinstance(error, HTTPError) and error.code < 500 and error.code not in (408, 429):
                raise
            if attempt == 3 or getattr(error, "errno", None) in (13, 28):
                raise


def vocal_weights(name, weights):
    import hashlib

    import torch

    _, file, digest = VOCAL_MODELS[name]
    if isinstance(weights, dict):
        # The Pod overlaps downloads with separation. Only the verified path is returned.
        path = weights[name].result()
    else:
        path = weights / file
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
                raise ValueError(file)
    return torch.load(path, map_location="cpu", weights_only=True)


def prepare_vocals(options):
    from concurrent.futures import ThreadPoolExecutor

    def fetch(name):
        base, file, digest = VOCAL_MODELS[name]
        path = Path.cwd() / file
        download_weight(base + file, path, digest)
        return path

    pool = ThreadPoolExecutor(max_workers=2)
    downloads = {name: pool.submit(fetch, name) for name in options}
    pool.shutdown(wait=False)
    return downloads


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


def vocal_pass(name, audio, device, weights, report):
    import torch
    import torch.nn.functional as F

    # Keep only one network and one stereo window on the accelerator at a time.
    mel = name == "gabox"
    size = 485100 if mel else 882000
    hop = size // 2
    length = audio.size(1)
    if isinstance(weights, dict):
        print("Gabox Karaoke HY" if mel else "gilliaan DeEffect", device, length, flush=True)
    with torch.inference_mode():
        predict = roformer(vocal_weights(name, weights), device, mel)
        result = torch.zeros_like(audio)
        weight = torch.zeros(length)
        ramp = torch.linspace(0, 1, size // 10)
        phase = "bgv" if mel else "dereverb"
        total = 1 + (max(0, length - size) + hop - 1) // hop
        report(phase, 0, total)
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
            report(phase, start // hop + 1, total)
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


def unmixx_window(w, audio):
    """Run the 24 kHz UNMIXX network using only the verified tensor state."""
    # Model and configuration: jihoojung0106/unmixx at the pinned revision above.
    # Input [batch, samples], output [batch, two sources, samples].
    import torch
    import torch.nn.functional as f

    def conv(x, name, stride=1, groups=1):
        kernel = w[name + ".weight"]
        op = f.conv1d if x.ndim == 3 else f.conv2d
        return op(x, kernel, w.get(name + ".bias"), stride, kernel.shape[-1] // 2, groups=groups)

    def norm(x, name, eps=1e-8):
        return f.group_norm(x, 1, w[name + ".weight"], w[name + ".bias"], eps)

    def layer(x, name):
        mean = x.mean(1, keepdim=True)
        var = x.var(1, unbiased=False, keepdim=True)
        return (x - mean) / (var + 1e-5).sqrt() * w[name + ".gamma"] + w[name + ".beta"]

    def block(x, name):
        def cn(z, key, groups=1, stride=1):
            key = name + ".0." + key
            return norm(conv(z, key + ".conv", stride, groups), key + ".norm")

        def fuse(local, context, key):
            def up(z):
                return f.interpolate(z, size=local.size(-1))
            gate = up(cn(context, key + ".global_act", 256).sigmoid())
            return cn(local, key + ".local_embedding", 256) * gate + up(cn(context, key + ".global_embedding", 256))

        # Each slice gets its own temporal pyramid, then attends across slices.
        n, c, rows, cols = x.shape
        z = x.transpose(1, 2).reshape(-1, c, cols).contiguous()
        y = f.prelu(cn(z, "proj_1x1"), w[name + ".0.proj_1x1.act.weight"])
        levels = []
        for i in range(5):
            y = cn(y, f"spp_dw.{i}", 256, 2 if i else 1)
            levels.append(y)
        g = sum(f.adaptive_avg_pool1d(t, y.size(-1)) for t in levels)
        g = conv(cn(g, "globalatt.fc1"), name + ".0.globalatt.dwconv", groups=256)
        g = cn(g.relu(), "globalatt.fc2")
        levels = [fuse(t, g, f"loc_glo_fus.{i}") for i, t in enumerate(levels[:4])]
        # The first upsampling pair combines levels 3 and 2.
        y = levels[2]
        for i in reversed(range(4)):
            y = fuse(levels[i], y, f"last_layer.{i}")
        z = (z + conv(y, name + ".0.res_conv")).reshape(n, rows, c, cols).permute(0, 2, 3, 1).contiguous()

        def project(t, key):
            prefix = name + ".1." + key
            return layer(f.prelu(conv(t, prefix + ".conv"), w[prefix + ".act.weight"]), prefix + ".norm")

        def heads(t, key):
            return torch.cat([project(t, f"{key}.{i}") for i in range(4)]).transpose(1, 2).flatten(2)

        k = heads(z, "Keys").transpose(1, 2)

        def attention(q):
            return ((q @ k) / q.size(-1) ** 0.5).softmax(-1)

        weights = (attention(heads(z, "Queries")) + attention(-heads(z.roll(c // 2, 1), "Queries_noise"))) / 2
        v = (weights @ heads(z, "Values")).reshape(4, n, cols, c // 4, rows)
        v = v.permute(1, 0, 3, 2, 4).reshape_as(z)
        return x + layer((z + project(v, "attn_concat_proj")).transpose(2, 3).contiguous(), name + ".2")

    win = torch.hann_window(960, device=audio.device)
    spec = torch.stft(audio, 960, 240, window=win, return_complex=True)
    widths = [1] * 40 + [4] * 10 + [10] * 8 + [20] * 8 + [40] * 3 + [41]
    bands = torch.stack((spec.real, spec.imag), 1).split(widths, 2)
    x = torch.stack([
        conv(norm(b.flatten(1, 2), f"BN.{i}.0", torch.finfo(audio.dtype).eps), f"BN.{i}.1")
        for i, b in enumerate(bands)
    ], 2)
    original = x
    for i in range(8):
        if i:
            x = f.prelu(conv(x + original, "separator.concat_block.0", groups=128), w["separator.concat_block.1.weight"])
        x = block(x.transpose(2, 3), "separator.freq_path")
        x = block(x.transpose(2, 3), "separator.frame_path")
    masks = []
    for i, size in enumerate(widths):
        z = conv(f.prelu(x[:, :, i], w[f"mask.{i}.0.weight"]), f"mask.{i}.1", groups=2)
        value, gate = z.reshape(len(audio), 2, 2, 2, size, -1).unbind(1)
        real, imag = (value * gate.sigmoid()).unbind(1)
        masks.append(torch.complex(real, imag))
    mask = torch.cat(masks, 2)
    mask = mask + (1 - mask.sum(1, keepdim=True)) / 2
    return torch.istft((mask * spec[:, None]).flatten(0, 1), 960, 240, window=win,
                       length=audio.size(-1)).reshape(len(audio), 2, -1)


def unmixx(lead, device, weights, report):
    """Order overlapping predictions before crossfading. Preserve A+B at source rate."""
    import torch
    import torchaudio.functional as af

    state = vocal_weights("unmixx", weights)["state_dict"]
    w = {k.removeprefix("audio_model."): v.to(device) for k, v in state.items()}
    # Work on bounded windows. A swap is the sign of the difference signal.
    width, hop = 6 * 24000, 4 * 24000
    with torch.inference_mode():
        pcm = af.resample(lead, 44100, 24000)
        difference = torch.zeros_like(pcm)
        fade = torch.linspace(0, 1, width - hop)
        total = 1 + (max(0, len(pcm) - width) + hop - 1) // hop
        report("duet", 0, total)
        for start in range(0, len(pcm), hop):
            x = pcm[start:start + width]
            if x.abs().max() < 1e-6:
                delta = torch.zeros_like(x)
            else:
                padded = torch.nn.functional.pad(x, (0, max(0, 24000 - len(x))))
                a, b = unmixx_window(w, padded[None].to(device))[0]
                delta = (a - b)[:len(x)].cpu()
            out = difference[start:start + len(x)]
            if start:
                n = min(len(fade), len(x))
                if torch.dot(out[:n], delta[:n]) < 0:
                    delta.neg_()
                delta[:n] = torch.lerp(out[:n], delta[:n], fade[:n])
            out.copy_(delta)
            report("duet", start // hop + 1, total)
            if start + width >= len(pcm):
                break
        a = (lead + af.resample(difference, 24000, 44100)[:len(lead)]) * 0.5
        return a, lead - a


def parse(data, remote):
    end = data.find(b"\n", 0, 81)
    if end < 0 or end + 1 >= len(data) or len(data) > LIMIT:
        raise ValueError("input")
    model, effort, tracks, channels, *analysis = data[:end].decode("ascii").split()
    fields = 2 if remote else 0
    options, analysis = analysis[fields:], analysis[:fields]
    if options and (
        model != "v1-Large" or options != [name for name in VOCAL_MODELS if name in options]
    ):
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


def no_progress(*_):
    pass


def spectral_masks(separator):
    # Stem Fission stores [heads, queries, keys] biases. PyTorch's fused CUDA
    # kernels accept a 4-D broadcast mask. A view keeps every learned value
    # and avoids materializing a full attention matrix for all 801 frames.
    for network in separator.separators.values():
        for layer in (network.encoder, network.decoder):
            bias = layer.attention.bias
            if bias.ndim == 3:
                bias.unsqueeze_(0)


def separate_windows(separator, wave, report):
    # Count the pinned Stem Fission pipeline's actual calls. Keep its own
    # overlap, edge padding and refinement passes, with no extra GPU sync.
    from stem_fission.pipeline import CHUNK_LENGTH

    hop = CHUNK_LENGTH // separator.overlap
    margin = CHUNK_LENGTH - hop
    samples = wave.size(1)
    padding = margin if samples > 2 * margin else 0
    total = (samples + padding + hop - 1) // hop
    run = separator._separate_chunk
    completed = 0

    def chunk(audio):
        nonlocal completed
        output = run(audio)
        completed += 1
        report("separate", completed, total)
        return output

    report("separate", 0, total)
    separator._separate_chunk = chunk
    try:
        return separator.separate(wave, 44100)
    finally:
        del separator._separate_chunk


def separate(data, *, remote=False, report=no_progress):
    model, effort, tracks, channels, pcm, _, options = parse(data, remote)
    import torch
    from stem_fission import StemSeparator, models

    torch.set_num_threads(min(8, os.cpu_count() or 1))
    wave = torch.frombuffer(pcm, dtype=torch.float32).view(channels, -1)
    if not torch.isfinite(wave).all():
        raise ValueError("PCM")
    stems = ["vocals"]
    # Large defines "other" as mix - (vocals + drums + bass). The mixer
    # needs the combined bed, so neither instrument network is needed.
    residual_bed = model == "v1-Large" and models.MODELS[model].residual == "other"
    if tracks == "all" and not residual_bed:
        stems.extend(["drums", "bass", "other"])
    if remote:
        models.WEIGHTS_URL = f"https://huggingface.co/facebook/stem-fission/resolve/{REVISION}"
        weights = prepare_vocals(options)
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
            weights_dir=None if remote else weights,
            device=device,
            dtype=dtype,
        )
        if remote:
            spectral_masks(separator)
            print("Stem Fission", model, effort, stems, torch.cuda.get_device_name(0), flush=True)
        parts = separate_windows(separator, wave, report) if remote else separator.separate(wave, 44100)
        if any(not torch.isfinite(part).all() for part in parts.values()):
            raise RuntimeError("non-finite stems")
        return parts

    for index, (device, dtype) in enumerate(devices):
        try:
            parts = infer(device, dtype)
            lead = parts["vocals"]
            outputs = []
            if tracks == "all":
                # Use the original wet lead, before BGV, dereverb or duet.
                if residual_bed:
                    outputs.append((wave - lead).mean(dim=0))
                else:
                    outputs.append((parts["drums"] + parts["bass"] + parts["other"]).mean(dim=0))
            del parts
            # Each model consumes stereo. Gabox predicts "other" (the karaoke
            # bed), whereas DeEffect predicts the dry foreground vocal.
            if "gabox" in options:
                report("bgv")
                bgv = vocal_pass("gabox", lead, device, weights, report)
                outputs.append(bgv.mean(dim=0))
                lead = lead - bgv
                del bgv
            if "deeffect" in options:
                report("dereverb")
                outputs.append(lead.mean(dim=0))
                lead = vocal_pass("deeffect", lead, device, weights, report)
            mono = lead.mean(dim=0)
            if "unmixx" in options:
                report("duet")
                mono, second = unmixx(mono, device, weights, report)
                outputs.append(second)
            outputs.insert(0, mono)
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


def install_pitch_cuda():
    """The optional ONNX provider is independent of PyTorch separation."""
    try:
        result = subprocess.run(
            ["node", "node_modules/onnxruntime-node/script/install.js"],
            env={**os.environ, "ONNXRUNTIME_NODE_INSTALL": "cuda12"},
            stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, timeout=120,
        )
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def process_song(data, report=no_progress, *, install_provider=None):
    model, _, tracks, channels, pcm, analysis, options = parse(data, True)
    mode, gate = analysis
    if mode not in ("split", "mftfa", "rmvpe", "fcpe", "swift") or not -160 <= float(gate) <= 0:
        raise ValueError("analysis")

    # Swift and the small frame graphs already use CPU. For the other modes
    # overlap provider installation with separation, joining at first use.
    gpu_pitch = "unmixx" in options and mode != "swift"
    provider = None
    if install_provider and mode != "swift":
        from concurrent.futures import ThreadPoolExecutor

        def install():
            return install_provider() or (gpu_pitch and install_provider())

        pool = ThreadPoolExecutor(max_workers=1)
        provider = pool.submit(install)
        pool.shutdown(wait=False)

    cpu = False

    def run(phase, audio, input_channels):
        nonlocal cpu, provider
        if provider:
            cpu = not provider.result()
            provider = None
            if cpu and gpu_pitch:
                raise RuntimeError("CUDA")
        command = ["node", "analysis.cjs", phase, mode, str(input_channels), gate]
        if not cpu:
            try:
                subprocess.run(command, input=audio, check=True)
                return
            except subprocess.CalledProcessError:
                if phase == "after" and mode in ("swift", "split", "mftfa"):
                    raise
                if gpu_pitch:
                    # Retry the exact same GPU input in a clean Node process.
                    subprocess.run(command, input=audio, check=True)
                    return
                # Retry in a clean process. Do not repeat a broken CUDA setup for B.
                cpu = True
        env = dict(os.environ, STVORHY_POD_CPU="1")
        subprocess.run(command, input=audio, check=True, env=env)

    melody = mode in ("split", "mftfa")
    if melody and model == "v1-Small":
        report("pitch")
        run("before", pcm, channels)
    report("separate")
    stems = separate(data, remote=True, report=report)
    import torch

    torch.cuda.empty_cache()
    # Plane 0 is the final mono guide (dry when dereverb was requested).
    guide_bytes = len(pcm) // channels
    if len(stems) != guide_bytes * (1 + (tracks == "all") + len(options)):
        raise ValueError("stem layout")

    def analyze(guide):
        if melody and model == "v1-Large":
            run("melody", guide, 1)
        run("after", guide, 1)
        return Path("analysis.gz").read_bytes()

    report("pitch")
    first = analyze(memoryview(stems)[:guide_bytes])
    if "unmixx" in options:
        report("pitchB")
        second = analyze(memoryview(stems)[-guide_bytes:])
        return b"".join((stems, len(first).to_bytes(4, "little"), first, second))
    return stems + first


# PyTorch caches the device count (including zero). Keep each attempt out
# of the process that will handle the song, even when a host is slow to start.
CUDA_PROBE = r"""
import ctypes
import errno
import os
import re
import sys

# On a cold host, keep the NVIDIA management driver initialized across a
# second device-open attempt. NVML alone cannot prove CUDA is usable.
if os.environ.get("STVORHY_CUDA_WARM"):
    try:
        management = ctypes.CDLL("libnvidia-ml.so.1")
        management.nvmlInit_v2()
    except (OSError, AttributeError):
        pass

try:
    import torch
except ImportError:
    sys.exit("dependency")
if not torch.version.cuda:
    sys.exit("build")
try:
    sample = torch.ones((16, 16), dtype=torch.bfloat16, device="cuda:0")
    if (sample @ sample)[0, 0].item() != 16:
        sys.exit("cuda")
except RuntimeError as error:
    # Let the bundled CUDA runtime initialize the device first. A manual
    # device open is diagnostic only and must not veto successful GPU math.
    try:
        os.close(os.open("/dev/nvidia-uvm", os.O_RDWR))
    except OSError as exc:
        if exc.errno == errno.EIO:
            sys.exit("uvm")
    code = re.search(r"Error (\d{1,3}):", str(error))
    if code and code[1] != "999":
        sys.exit(code[1])
    try:
        lib = ctypes.CDLL("libcuda.so.1")
    except OSError:
        sys.exit("driver")
    n = ctypes.c_int()
    rc = lib.cuInit(0) or lib.cuDeviceGetCount(ctypes.byref(n))
    if code:
        rc = 999
    sys.exit(str(rc or ("device" if not n.value else "cuda")))
"""


class CudaFailure(RuntimeError):
    def __init__(self, result):
        self.cuda = int(result) if result.isdecimal() and len(result) <= 3 else 0
        self.reason = "cuda"
        if result in ("uvm", "uvmreboot", "uvmreset"):
            self.reason = result
        elif self.cuda in (35, 803, 804):
            self.reason = "incompatible"
        elif result in ("100", "device"):
            self.reason = "device"
        elif result == "driver":
            self.reason = "driver"
        elif result == "802":
            self.reason = "initializing"
        elif result == "2":
            self.reason = "vram"


def native_cuda_driver():
    """Locate the container-mounted user driver matching the running kernel."""
    import re

    try:
        line = Path("/proc/driver/nvidia/version").read_text().splitlines()[0]
    except (OSError, IndexError):
        return
    version = re.search(r"\b(\d{3,4}\.\d+\.\d+)\b", line)
    if version:
        for folder in ("/usr/lib/x86_64-linux-gnu", "/usr/local/nvidia/lib64", "/usr/lib64"):
            path = Path(folder) / ("libcuda.so." + version[1])
            if path.is_file():
                return str(path)


def uvm_recovery(timeout):
    """Read the driver's recommendation. Never reset a shared physical GPU."""
    import re

    try:
        status = subprocess.run(
            ["nvidia-smi", "-q"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=timeout, check=True,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return
    # Some driver versions don't report a recovery action. Neither nvidia-smi
    # success nor 'None' proves that the UVM kernel device is working.
    actions = re.findall(rb"^\s*GPU Recovery Action\s*:\s*([^\r\n]+)", status or b"", re.MULTILINE)
    actions = {value.strip().lower() for value in actions}
    if actions & {b"reboot", b"system reboot"}:
        return "uvmreboot"
    if actions & {b"reset", b"bus reset", b"drain and reset"}:
        return "uvmreset"


def wait_for_cuda(report):
    import ctypes
    from time import monotonic, sleep

    report("cuda")
    deadline = monotonic() + 40
    error = None
    driver = None
    for delay in (0, 2, 4, 8, 12):
        env = None
        if delay:
            if deadline - monotonic() <= delay + 1:
                break
            # Correct a shadowing toolkit/compat driver only after a failed
            # probe. Never change the host driver or touch another tenant's GPU.
            env = dict(os.environ, STVORHY_CUDA_WARM="1")
            driver = native_cuda_driver()
            if driver:
                env["LD_PRELOAD"] = (driver + " " + env.get("LD_PRELOAD", "")).strip()
            sleep(delay)
        try:
            proc = subprocess.run(
                [sys.executable, "-I", "-c", CUDA_PROBE],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                env=env,
                timeout=min(15, deadline - monotonic()),
            )
        except subprocess.TimeoutExpired:
            error = CudaFailure("cuda")
            continue
        if not proc.returncode:
            if driver:
                # Keep the tested driver for PyTorch and the Node pitch workers.
                ctypes.CDLL(driver, mode=ctypes.RTLD_GLOBAL)
                os.environ["LD_PRELOAD"] = env["LD_PRELOAD"]
            return
        if proc.returncode < 0:
            proc.check_returncode()
        result = proc.stderr.decode("utf8", "replace").strip().split("\n")[-1]
        if result in ("dependency", "build"):
            report("torch")
            raise ImportError("torch")
        # Only short-circuit the backoff after a fresh process with a warm
        # driver also got EIO, and the driver requests host-level recovery.
        if delay == 2 and result == "uvm" and error and error.reason == "uvm":
            remaining = deadline - monotonic()
            action = uvm_recovery(min(3, remaining)) if remaining > 0 else None
            if action:
                raise CudaFailure(action)
        error = CudaFailure(result)
    raise error


def failure_status(stage, error):
    """Only send stable codes. Installer text can contain signed URLs or environment values."""
    import re

    if isinstance(error, CudaFailure):
        return f"error:cuda:{error.reason}:0:0:{error.cuda}"
    output = getattr(error, "output", None)
    message = output.decode("utf-8", "replace") if isinstance(output, bytes) else str(output or error)
    code = getattr(error, "returncode", None)
    http = re.search(r"(?:HTTP(?: Error)?[ :]+|status(?: code)?[ :=]+)([45]\d\d)\b", message, re.I)
    reason = "failed"
    if isinstance(error, MemoryError):
        reason = "memory"
    elif isinstance(error, FileNotFoundError):
        reason = "missing"
    elif isinstance(error, ImportError):
        reason = "dependency"
    elif isinstance(error, (TimeoutError, subprocess.TimeoutExpired)):
        reason = "timeout"
    elif isinstance(error, OSError) and error.errno == 28:
        reason = "disk"
    else:
        for pattern, kind in (
            ("CUDA out of memory|CUDA error: out of memory", "vram"),
            ("^CUDA$|no NVIDIA driver|CUDA driver version|CUDA initialization", "cuda"),
            ("no space left|ENOSPC", "disk"),
            ("out of memory|cannot allocate memory", "memory"),
            ("certificate verify failed|SSL certificate|CERT_HAS_EXPIRED", "tls"),
            ("timed? ?out|ETIMEDOUT", "timeout"),
            ("name resolution|ENOTFOUND|connection (?:reset|refused)|network is unreachable|ECONNRESET", "network"),
            ("do not match the hashes|hash mismatch|model digest|invalid hash|checksum", "hash"),
            ("permission denied|EACCES|externally-managed-environment", "permission"),
            ("no matching distribution|could not find a version|ETARGET|unsupported wheel", "version"),
            ("no module named|cannot open shared object file", "dependency"),
        ):
            if re.search(pattern, message, re.I):
                reason = kind
                break
    if code is not None and code < 0:
        reason = "signal"
    return f"error:{stage}:{reason}:{code or 0}:{http[1] if http else 0}"


def prefetch(model):
    """Use the upload window to fill this Pod's private PyTorch cache."""
    from threading import Thread

    # Byte totals for the encoder and vocal separator in REVISION.
    total = {"v1-Large": 3358700595 + 259305076, "v1-Small": 1612655987 + 161745483}.get(model)
    if not total:
        return
    hub = Path.cwd() / "hub"
    folder = hub / "checkpoints"
    folder.mkdir(parents=True, exist_ok=True)
    error = None

    def download():
        nonlocal error
        try:
            from concurrent.futures import ThreadPoolExecutor

            import torch
            from stem_fission import models

            torch.hub.set_dir(str(hub))
            spec = models.MODELS[model]
            files = [spec.encoder_weights] + [f for names, f in spec.separator_weights.items() if "vocals" in names]

            def fetch(file):
                url = f"https://huggingface.co/facebook/stem-fission/resolve/{REVISION}/{file}"
                digest = Path(file).stem.rsplit("-", 1)[1]
                download_weight(url, folder / file, digest)

            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(fetch, files))
        except Exception as exc:
            error = exc

    thread = Thread(target=download, daemon=True)
    thread.start()

    def finish(report):
        report("weights")
        while thread.is_alive():
            try:
                # A verified .partial file is renamed in this same directory.
                size = sum(p.stat().st_size for p in folder.iterdir())
                report("weights", min(size, total), total)
            except FileNotFoundError:
                pass
            thread.join(0.5)
        if error:
            raise error

    return finish


def install(report):
    import site
    import tempfile

    wait_for_cuda(report)
    os.chdir(tempfile.mkdtemp())
    Path("package.json").write_text('{"private":true}')

    # The image provides torch. PCM bypasses the optional TorchCodec decoder.
    # The CUDA image uses an externally managed Python. Keep the Pod's extra
    # packages in a private directory without modifying the image's torch.
    deps = str(Path.cwd() / "packages")
    pip = [sys.executable, "-m", "pip", "install", "--target", deps, "--no-deps", "--no-cache-dir"]

    def step(stage, command, **kwargs):
        report(stage)
        # Bound memory and never echo raw package manager output to the client.
        with tempfile.TemporaryFile() as log:
            result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, **kwargs)
            if result.returncode:
                log.seek(max(0, log.tell() - 8192))
                raise subprocess.CalledProcessError(result.returncode, command, output=log.read())

    step("audio", pip + ["--index-url", "https://download.pytorch.org/whl/cu128", "torchaudio==2.11.0+cu128"])
    step("packages", pip + [SOURCE, "nodejs-wheel==24.14.1", "nodejs-wheel-binaries==24.14.1"])
    sys.path.insert(0, deps)
    os.environ["STVORHY_POD_CACHE"] = "1"
    os.environ["PYTHONPATH"] = deps
    os.environ["PATH"] = deps + "/bin:" + os.environ["PATH"]
    finish = prefetch(os.environ.pop("STVORHY_MODEL", ""))
    step("onnx", ["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts", "onnxruntime-node@1.24.3"])
    # Share the CUDA runtime and cuDNN provided by the PyTorch container.
    libs = [
        str(lib)
        for root in site.getsitepackages()
        for pattern in ("nvidia/*/lib", "torch/lib")
        for lib in Path(root).glob(pattern)
    ]
    os.environ["LD_LIBRARY_PATH"] = ":".join([*libs, os.environ.get("LD_LIBRARY_PATH", "")])
    return finish


def serve(token, infer, port=8000, analysis_hash=None, prepare=None):
    import gzip
    from hashlib import sha256
    from hmac import compare_digest
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from socketserver import ThreadingMixIn
    from threading import BoundedSemaphore, Lock, Thread
    from time import monotonic

    # A stalled proxy socket must not block the remaining transfers or status.
    # Only the commit and the one-time start are serialized, never socket I/O.
    commit = Lock()
    slots = BoundedSemaphore(12)
    # The proxy URL survives a container restart. Mark the instance so
    # that the client can distinguish a draining worker from its successor.
    instance = os.urandom(8).hex()

    class Server(ThreadingMixIn, HTTPServer):
        daemon_threads = True

        def process_request(self, request, address):
            if not slots.acquire(blocking=False):
                self.shutdown_request(request)
                return
            try:
                super().process_request(request, address)
            except Exception:
                slots.release()
                raise

        def process_request_thread(self, request, address):
            try:
                super().process_request_thread(request, address)
            finally:
                slots.release()

    data = bytearray()
    pending = {}
    state = "install:torch" if prepare else ("setup" if analysis_hash else "ready")
    result = None
    finish = None
    started = None
    last = monotonic()

    def worker(installing=False):
        nonlocal result, state, last, finish
        phase = "torch" if installing else "separate"

        def report(name, completed=None, total=None):
            nonlocal phase, state
            phase = name
            step = ("install:" if installing else "running:") + name
            if completed is None:
                state = step
                print("Stvorhy " + state, flush=True)
            else:
                state = f"{step}:{completed}:{total}"

        try:
            if installing:
                finish = prepare(report)
                state = "setup" if analysis_hash else "ready"
            else:
                if finish:
                    finish(report)
                result = infer(data, report) if prepare else infer(data)
                state = "done"
        except Exception as error:
            # Keep the authenticated status route alive for the next poll.
            # An unclaimed failure still expires even if the client disappears.
            last = monotonic()
            state = failure_status(phase, error)
            print("Stvorhy " + state, flush=True)
        finally:
            if not installing:
                data.clear()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, body=b""):
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "authorization, content-type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            if self.path == "/status" and status == 200:
                self.send_header("Access-Control-Expose-Headers", "X-Stvorhy-Worker")
                self.send_header("X-Stvorhy-Worker", instance)
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.reply(204)

        def commit_block(self, block):
            nonlocal state, started
            if self.path == started:
                return 202
            if self.path == "/analysis" and analysis_hash and state in ("setup", "ready"):
                # Pin executable content to the original create request.
                if not compare_digest(sha256(block).hexdigest(), analysis_hash):
                    return 400
                Path("analysis.cjs").write_bytes(gzip.decompress(block))
                state = "ready"
                return 204
            if state != "ready":
                return 409
            if self.path.startswith("/input/"):
                offset = int(self.path.removeprefix("/input/"))
                if not block or offset < 0 or offset % CHUNK or offset + len(block) > LIMIT:
                    return 413
                # A replay must match the entire block, including its length.
                if offset < len(data):
                    if memoryview(data)[offset : offset + CHUNK] != block:
                        return 409
                elif pending.setdefault(offset, block) != block:
                    return 409
                while len(data) in pending:
                    data.extend(pending.pop(len(data)))
                return 204
            if data and not pending and self.path == f"/run/{len(data)}":
                started = self.path
                state = "running"
                Thread(target=worker, daemon=True).start()
                return 202
            return 409

        def do_GET(self):
            nonlocal last
            if not compare_digest(self.headers.get("Authorization", ""), "Bearer " + token):
                return self.reply(403)
            last = monotonic()
            if self.path == "/status":
                current = state
                status = f"done:{len(result)}" if current == "done" else current
                return self.reply(200, status.encode())
            if self.command == "POST":
                size = int(self.headers.get("Content-Length", "0"))
                limit = 256 * 1024 if self.path == "/analysis" else CHUNK
                if not 0 <= size <= limit:
                    return self.reply(413)
                block = self.rfile.read(size)
                if len(block) != size:
                    return self.reply(400)
                with commit:
                    code = self.commit_block(block)
                return self.reply(code)
            if state == "done" and self.path.startswith("/output/"):
                offset = int(self.path.removeprefix("/output/"))
                if 0 <= offset < len(result):
                    return self.reply(200, memoryview(result)[offset : offset + CHUNK])
            self.reply(409)

        do_POST = do_GET

    with Server(("0.0.0.0", port), Handler) as server:
        server.timeout = 2
        Handler.timeout = 60
        # Runpod terminates the Pod on process exit, including lost clients.
        print("Stvorhy listening on 0.0.0.0:%d" % port, flush=True)
        if prepare:
            Thread(target=worker, args=(True,), daemon=True).start()
        while monotonic() - last < (120 if state == "done" else 60 if state.startswith("error:") else 300):
            server.handle_request()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "pod":
        from functools import partial
        import signal

        signal.alarm(3600)
        token = os.environ.pop("STVORHY_TOKEN")
        infer = partial(process_song, install_provider=install_pitch_cuda)
        serve(token, infer, analysis_hash=sys.argv[2], prepare=install)
    elif sys.argv[1:] == ["local"]:
        out = sys.stdout.buffer
        sys.stdout = sys.stderr
        out.write(separate(bytearray(sys.stdin.buffer.read(LIMIT + 1))))
    else:
        raise SystemExit(2)
