"""Offline desktop model process. stdin and stdout are private pipes.
The launcher selects the Python environment. Only fixed, local checkpoints.
"""

import json
import os
import sys
from pathlib import Path

home = Path(os.environ["STVORHY_ENGINES"]).resolve()
weights = home / "weights"
action = sys.argv[1]
out = sys.stdout.buffer
sys.stdout = sys.stderr
os.environ.update(
    NLTK_DATA=str(home / "nltk_data"),
    HF_HUB_OFFLINE="1",
    TRANSFORMERS_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
)


def emit(obj):
    out.write(json.dumps(obj, allow_nan=False, ensure_ascii=False).encode())


def available():
    manifest = {
        "sub": (
            "py",
            "SubRoformer/checkpoints/subroformer_base_4stem_1400000_ema_fp16.safetensors",
        ),
        "qwen": ("qpy", "Qwen3-ASR-0.6B/model.safetensors"),
        "qwen17": ("qpy", "Qwen3-ASR-1.7B/model.safetensors.index.json"),
        "md": ("py", "run1.ckpt"),
        "stars": (
            "starsenv",
            "STARS/stars_chinese_english_bilingual/model_ckpt_steps_300000.ckpt",
        ),
        "kara": ("kara", "echora-kara-300m/model.safetensors"),
        "tract": ("tract", "tract/tt2.pt"),
    }
    return [
        name
        for name, (env, asset) in manifest.items()
        if (home / env / "bin/python").is_file()
        and (weights / asset).is_file()
        and (
            name != "tract"
            or all(
                (weights / "tract/wavlm" / file).is_file()
                for file in ("config.json", "pytorch_model.bin")
            )
        )
        and (
            not name.startswith("qwen")
            or (weights / "Qwen3-ForcedAligner-0.6B/model.safetensors").is_file()
        )
    ]


if action == "list":
    emit(available())
    sys.exit()
if action not in available():
    raise ValueError("Engine not installed")

import numpy as np
import torch
import soxr

torch.set_num_threads(max(1, min(6, (os.cpu_count() or 2) // 2)))
torch.set_grad_enabled(False)
device = "cpu"
if not os.environ.get("STVORHY_CPU") and action in ("sub", "qwen", "qwen17", "md", "stars"):
    for backend in ("cuda", "xpu", "mps"):
        api = getattr(torch, backend, None)
        if api is not None and api.is_available():
            device = backend
            break

if device != "cpu":
    # Retry in a clean process. A GPU failure can leave the allocator or
    # the model unusable. Rust retains the original PCM and timing data.
    def retry_on_cpu(kind, error, traceback):
        sys.__excepthook__(kind, error, traceback)
        if issubclass(kind, (RuntimeError, ValueError, AssertionError, TypeError)):
            os._exit(75)

    sys.excepthook = retry_on_cpu
if action in ("kara", "stars"):
    lyrics = json.loads(sys.stdin.buffer.readline(1 << 20))


def asr_windows(stream):
    # Preserve the filter history across input blocks. Flush only at the
    # true end so the aligner's 20 s grid never shifts by a sample.
    resampler = soxr.ResampleStream(44100, 16000, 1, dtype="float32")
    block_bytes = 65536 * 4
    size = 20 * 16000
    window = np.empty(size, dtype=np.float32)
    used = 0
    seen = False
    while True:
        raw = stream.read(block_bytes)
        last = len(raw) < block_bytes
        block = np.frombuffer(raw, dtype="<f4")
        if not np.isfinite(block).all():
            raise ValueError("PCM")
        seen |= bool(len(block))
        samples = resampler.resample_chunk(block, last=last)
        while len(samples):
            count = min(size - used, len(samples))
            window[used : used + count] = samples[:count]
            used += count
            samples = samples[count:]
            if used == size:
                yield window
                window = np.empty(size, dtype=np.float32)
                used = 0
        if last:
            if not seen:
                raise ValueError("PCM")
            if used:
                yield window[:used]
            return


if not action.startswith("qwen"):
    pcm = np.frombuffer(sys.stdin.buffer.read(), dtype="<f4")
    if not len(pcm) or not np.isfinite(pcm).all():
        raise ValueError("PCM")

if action == "sub":
    from subroformer.inference.engine import (
        load_separator,
        separate_audio,
        resolve_amp_dtype,
    )

    model, config = load_separator(
        weights / "SubRoformer/configs/sbroformer_base_4stem.yaml",
        weights
        / "SubRoformer/checkpoints/subroformer_base_4stem_1400000_ema_fp16.safetensors",
        device=device,
        local_files_only=True,
    )
    stereo = pcm.reshape(2, -1)
    # Process both channels together so the resampler always uses one clock.
    audio = soxr.resample(stereo.T, 44100, 48000).T
    stems = separate_audio(
        model,
        audio,
        config,
        hop_ratio=2,
        amp_dtype=resolve_amp_dtype(torch.device(device)),
    )
    mono = soxr.resample(stems["vocals"].mean(axis=0), 48000, 44100)
    out.write(mono[: stereo.shape[1]].astype("<f4", copy=False).tobytes())
elif action.startswith("qwen"):
    from qwen_asr import Qwen3ASRModel

    opts = dict(
        device_map=device, dtype=torch.float16 if device == "cuda" else torch.float32
    )
    model = Qwen3ASRModel.from_pretrained(
        str(weights / ("Qwen3-ASR-1.7B" if action == "qwen17" else "Qwen3-ASR-0.6B")),
        **opts,
        max_inference_batch_size=1,
        max_new_tokens=512,
        forced_aligner=str(weights / "Qwen3-ForcedAligner-0.6B"),
        forced_aligner_kwargs=opts,
    )
    words = []
    for index, chunk in enumerate(asr_windows(sys.stdin.buffer)):
        if len(chunk) < 1600 or np.max(np.abs(chunk)) < 0.001:
            continue
        result = model.transcribe(
            audio=(chunk, 16000), language="Korean", return_time_stamps=True
        )[0]
        if result.time_stamps:
            for item in result.time_stamps.items:
                if 0 <= item.start_time < item.end_time <= len(chunk) / 16000 + 0.1:
                    words.append(dict(t=index * 20 + item.start_time, text=item.text))
    emit(words)
elif action == "md":
    from md_beat_this.inference import Audio2Beats

    torch.manual_seed(0)
    model = Audio2Beats(
        checkpoint_path=str(weights / "run1.ckpt"),
        device=device,
        steps=8,
        snippets=True,
    )
    beats, bars = model(pcm.copy(), 22050)
    emit(dict(beats=beats.tolist(), bars=bars.tolist()))
elif action == "kara":
    import soundfile as sf
    import nltk

    nltk.data.find("corpora/cmudict")
    from echora_kara.inference.cli import main
    import tempfile

    # The upstream CLI is a separate installation. Limit its temporary data
    # to one private directory, cleaned even when the alignment fails.
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        (folder / "i.txt").write_text("\n".join(lyrics), encoding="utf8")
        sf.write(folder / "input.wav", pcm, 44100, subtype="FLOAT")
        lid = home / "resources/lid.176.ftz"
        if lid.is_file():
            os.environ["ECHORA_KARA_LID_MODEL"] = str(lid)
        os.environ.update(
            ECHORA_KARA_TEXT_BONUS="0.4", ECHORA_KARA_IN_LINE_GAP_COST="0.2"
        )
        os.chdir(work)
        main(
            [
                "--path_io",
                work,
                "--input_audio",
                str(folder / "input.wav"),
                "--input_text",
                "i.txt",
                "--model",
                "yohane",
                "--hf_model_path",
                str(weights / "echora-kara-300m"),
                "--label_rules",
                "v3-sung",
                "--lang",
                "auto",
                "--head_correct",
                "0",
                "--tail_correct",
                "0",
                "--timing_offset_ms",
                "0",
                "--min_token_ms",
                "100",
                "--min_letter_ms",
                "40",
                "--duration_pace_ratio",
                "0.9",
                "--vocal_activity_weight",
                "2.0",
                "--exact_frame_clock",
                "--blank_free_tokens",
                "--background_decoding",
            ]
        )
        data = json.loads((folder / "o.alignment.json").read_text())
        emit([line["start_ms"] for line in data["alignment"]["lines"]])

elif action == "stars":
    # The STARS bilingual checkpoint consumes its own English and Mandarin
    # pronunciation vocabulary. Never transliterate Korean into either language.
    def stars(home, pcm, lyrics):
        import sys, os, tempfile, json
        import numpy as np
        import torch, soundfile as sf
        from pathlib import Path

        base = home / "STARS"
        os.chdir(base)
        sys.path.insert(0, str(base))
        from inference import stars as api
        from scripts.mixedtext2phoneme import process_mixed, get_phone

        ckpt = (
            home
            / "weights/STARS/stars_chinese_english_bilingual/model_ckpt_steps_300000.ckpt"
        )
        # Current PyTorch refuses non-ZIP checkpoints under weights_only.
        # Old local installations still have the original CPU runtime.
        converted = home / "resources/stars-300000.zip.ckpt"
        if converted.is_file():
            ckpt = converted
        vocab = base / "chinese_and_english_phone_set.json"
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp)
            sys.argv = [
                "stars",
                "--ckpt",
                str(ckpt),
                "--config",
                "configs/stars_bilingual.yaml",
                "--phset",
                str(vocab),
                "-o",
                str(out),
            ]
            engine = api.AlignInfer(num_gpus=0)
            h = engine.hparams = api.set_hparams(
                config=engine.args.config,
                print_hparams=False,
                hparams_str="note_bd_threshold=0.85",
            )
            (out / "phone_set.json").write_bytes(vocab.read_bytes())
            h["processed_data_dir"] = str(out)
            model = engine.build_model(torch.device(device), False)
            rate, hop = h["audio_sample_rate"], h["hop_size"]
            detected = []
            for k, (start, end, text) in enumerate(lyrics):
                raw = pcm[round(start * 44100) : round(end * 44100)]
                if len(raw) < 22050 or not text.strip():
                    continue
                struct, _ = process_mixed(
                    text,
                    dict(use_tone=False, with_phsep=True, add_eos_bos=False),
                    dict(latin_lang="english", with_phsep=True, add_eos_bos=False),
                )
                words, ph, indices, _ = get_phone(struct)
                if not ph:
                    continue
                wav = str(out / "clip.wav")
                sf.write(wav, raw, 44100)
                item = dict(
                    item_name=str(k), wav_fn=wav, word=words, ph=ph, ph2words=indices
                )
                data = api.AlignInferDataset([item], h, 0)
                b = data.collater([data[0]])
                n = int(b["lens"][0])
                f0 = api.get_pitch_extractor("parselmouth")(
                    b["wav"][0].numpy(),
                    audio_sample_rate=rate,
                    hop_size=hop,
                    f0_max=h["f0_max"],
                    f0_min=h["f0_min"],
                )
                pitch, uv = api.norm_interp_f0(f0[:n])
                pitch = api.pad_or_cut_xd(torch.FloatTensor(pitch), n, 0)
                uv = api.pad_or_cut_xd(torch.FloatTensor(uv), n, 0)
                coarse = api.f0_to_coarse(api.denorm_f0(pitch, uv))
                args = {
                    key: b[key].to(device) if torch.is_tensor(b[key]) else b[key]
                    for key in (
                        "mel_nonpadding",
                        "mel2ph",
                        "mel2word",
                        "ph_bd",
                        "word_bd",
                        "ph",
                        "ph_lengths",
                        "mel_lengths",
                        "ph2words",
                    )
                }
                result = model(
                    mel=b["mels"].to(device),
                    pitch=coarse[None].to(device),
                    uv=uv.long()[None].to(device),
                    train=False,
                    global_steps=engine.global_steps,
                    **args,
                )
                scores = torch.sigmoid(result["tech_logits"][0]).cpu()
                for i, (a, z, *_) in enumerate(result["ph_of_list"][0]):
                    detected.append(
                        [
                            start + float(a) * hop / rate,
                            start + float(z) * hop / rate,
                            float(scores[i, 3]),
                        ]
                    )
            return detected

    emit(stars(home, pcm, lyrics))
