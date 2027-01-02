"""Verify the built UI, microphone permissions and embedded audio assets in each APK."""

import json
import os
import re
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from struct import unpack_from
from zipfile import ZIP_STORED, ZipFile

import brotli

MODEL_PART_SIZE = 4 * 1024 * 1024


def model_parts(path, digest):
    # The ordered pieces in the APK must reconstruct the original model.
    # A single large response can crash Android in Rust.handleRequest.
    size = path.stat().st_size
    parts = {}
    assembled = sha256()
    for index, start in enumerate(range(0, size, MODEL_PART_SIZE)):
        part = path.with_suffix(f".{index}.onnx")
        relative = part.relative_to("public")
        data = (Path("dist") / relative).read_bytes()
        if len(data) != min(MODEL_PART_SIZE, size - start):
            raise SystemExit(f"Wrong model part size: {relative}")
        assembled.update(data)
        parts[sha256(data).hexdigest()] = relative.as_posix()
    if assembled.hexdigest() != digest:
        raise SystemExit(f"Incorrect Android model parts: {path}")
    return parts


def expected_assets():
    hashes = {}
    # Gradle can pick up a library from a previous build of another ABI.
    # Check the hashed entries referenced by the current frontend as well.
    dist = Path("dist")
    for page in ("index.html", "processing.html"):
        html = (dist / page).read_text()
        entries = re.findall(r'(?:src|href)="/(assets/[^"]+\.(?:js|css))"', html)
        if not any(name.endswith(".js") for name in entries):
            raise SystemExit(f"Missing frontend entry in dist/{page}")
        for name in entries:
            hashes[sha256((dist / name).read_bytes()).hexdigest()] = name
    for pattern in (
        "Tract-*.js",
        "Tract-*.css",
        "analyze.worker-*.js",
        "fission-*.js",
        "importSong-*.js",
        "pod.generated-*.js",
        "beat.worker-*.js",
        "opensheetmusicdisplay.min-*.js",
        "verovio-module-*.js",
        "match.worker-*.js",
        "signalsmith-stretch-wasm-*.wasm",
    ):
        files = list((dist / "assets").glob(pattern))
        if len(files) != 1:
            raise SystemExit(f"Expected one audio asset matching {pattern}")
        file = files[0]
        hashes[sha256(file.read_bytes()).hexdigest()] = file.relative_to(
            dist
        ).as_posix()
    for pattern in (
        "structure.worker-*.js",
        "choir.worker-*.js",
        "lyrics.worker-*.js",
        "Japanese-*.js",
        "reading.worker-*.js",
        "ReadingEditor-*.js",
        "expert.worker-*.js",
        "burg.worker-*.js",
        "inference.worker-*.js",
        "preview.worker-*.js",
        "movie.worker-*.js",
        "download-*.js",
        "pdf.worker.min-*.mjs",
        "abcjs-*.js",
    ):
        assets = list((dist / "assets").glob(pattern))
        if len(assets) != 1:
            raise SystemExit(f"Missing built analysis asset {pattern}")
        hashes[sha256(assets[0].read_bytes()).hexdigest()] = (
            assets[0].relative_to(dist).as_posix()
        )
    # Recording and the analysis worker use the same algorithm, but Vite
    # may emit a separate JS module per context. Verify both entry graphs
    # and every emitted JS, WASM and stylesheet, not just one name match.
    bundle = dist / "assets"
    stretches = {f.name for f in bundle.glob("stretch-*.js")}
    for entry in ("recording-*.js", "analyze.worker-*.js"):
        parents = list(bundle.glob(entry))
        if len(parents) != 1 or not any(
            name in parents[0].read_text() for name in stretches
        ):
            raise SystemExit(f"Missing stretch dependency for {entry}")
    for path in bundle.iterdir():
        if path.suffix in {".js", ".css", ".mjs", ".wasm"}:
            hashes[sha256(path.read_bytes()).hexdigest()] = path.relative_to(dist).as_posix()
    for asset in ("ipadic.bin", "connections.bin"):
        path = Path("public/dictionaries") / asset
        if not path.stat().st_size:
            raise SystemExit(f"Empty dictionary asset {path.name}")
        hashes[sha256(path.read_bytes()).hexdigest()] = path.relative_to("public").as_posix()
    examples = list(Path("public/vocalset").glob("*.wav"))
    if len(examples) < 26:
        raise SystemExit("Expected packaged singing examples")
    for f in examples:
        hashes[sha256(f.read_bytes()).hexdigest()] = f.relative_to("public").as_posix()
    for line in Path("MODELS.sha256").read_text().splitlines():
        digest, name = line.split()
        if (
            name.startswith("public/models/")
            and name.endswith(".onnx")
            and Path(name).stat().st_size > MODEL_PART_SIZE
        ):
            hashes.update(model_parts(Path(name), digest))
        elif name.startswith(("public/models/", "public/readings/", "public/lessons/")):
            hashes[digest] = name.removeprefix("public/")
    for file in Path("public/runtime").rglob("*"):
        if file.suffix in {".wasm", ".mjs"}:
            hashes[sha256(file.read_bytes()).hexdigest()] = file.relative_to(
                "public"
            ).as_posix()
    if "runtime/ort-wasm-simd-threaded.wasm" not in hashes.values():
        raise SystemExit("Run npm run prepare:audio first")
    return hashes


# The two release ABIs are little-endian ELF64. Read just the header and
# segment table, even for the large library containing the lesson media.
def check_elf(stream, name):
    header = stream.read(64)
    # The Python runtime also packages its standard library as a ZIP asset.
    if name.endswith("/libpython.zip.so") and header.startswith(b"PK\x03\x04"):
        return
    if len(header) != 64 or not header.startswith(b"\x7fELF\x02\x01"):
        raise SystemExit(f"{name}: expected a little-endian ELF64 library")
    offset = unpack_from("<Q", header, 32)[0]
    size, count = unpack_from("<HH", header, 54)
    if size != 56 or offset < 64:
        raise SystemExit(f"{name}: invalid ELF64 program header table")
    stream.seek(offset)
    loads = 0
    for _ in range(count):
        segment = stream.read(size)
        if len(segment) != size:
            raise SystemExit(f"{name}: incomplete ELF64 program header")
        kind, _, position, address, _, _, _, align = unpack_from("<II6Q", segment)
        if kind != 1:  # PT_LOAD
            continue
        loads += 1
        if align < 16384 or align & (align - 1) or (address - position) % align:
            raise SystemExit(
                f"{name}: PT_LOAD {loads} is not 16 KiB compatible "
                f"(alignment {align}, offset {position:#x}, address {address:#x})"
            )
    if not loads:
        raise SystemExit(f"{name}: missing PT_LOAD segments")


def check(apk):
    version = json.loads(Path("src-tauri/tauri.conf.json").read_text())["version"]
    manifest = subprocess.check_output(
        ["aapt", "dump", "xmltree", apk, "AndroidManifest.xml"], text=True
    )
    # Validate the packed MainActivity rather than just the source manifest.
    # Keep the WebView's microphone plugin on density, font scale, font weight,
    # color mode and asset path changes (e.g. a new system theme overlay).
    main = next((block for block in re.split(r"(?m)^ *E: ", manifest)
                 if block.startswith("activity ") and ".MainActivity" in block), "")
    flags = re.search(r"android:configChanges.*\)(0x[0-9A-Fa-f]+)", main)
    required = 0x1000 | 0x40000000 | 0x10000000 | 0x4000 | 0x80000000
    if not flags or int(flags[1], 16) & required != required:
        raise SystemExit(f"{apk}: display or theme changes can tear down the microphone plugin")
    if "ai.onnxruntime.TelemetryInitializer" in manifest:
        raise SystemExit(f"{apk}: unexpected ONNX Runtime telemetry provider")
    service = next((block for block in re.split(r"(?m)^ *E: ", manifest)
                    if block.startswith("service ") and ".SeparationService" in block), "")
    if '":separation"' not in service or not re.search(r"android:exported.*\)0x0\b", service):
        raise SystemExit(f"{apk}: missing private separation process")
    package = subprocess.check_output(["aapt", "dump", "badging", apk], text=True)
    if f"versionName='{version}'" not in package.splitlines()[0]:
        raise SystemExit(f"{apk}: Android version differs from {version}")
    permissions = subprocess.check_output(
        ["aapt", "dump", "permissions", apk], text=True
    )
    if "android.permission.CAMERA" not in permissions:
        raise SystemExit(f"{apk}: missing optional camera permission")
    if "android.permission.RECORD_AUDIO" not in permissions:
        raise SystemExit(f"{apk}: missing microphone permission")
    for name in (
        "FOREGROUND_SERVICE",
        "FOREGROUND_SERVICE_DATA_SYNC",
        "FOREGROUND_SERVICE_MEDIA_PROCESSING",
        "WAKE_LOCK",
        "POST_NOTIFICATIONS",
    ):
        if f"name='android.permission.{name}'" not in permissions:
            raise SystemExit(f"{apk}: missing processing permission {name}")
    if "android.permission.FOREGROUND_SERVICE_MICROPHONE" in permissions:
        raise SystemExit(f"{apk}: unexpected background microphone permission")
    if "android.permission.MODIFY_AUDIO_SETTINGS" in permissions:
        raise SystemExit(f"{apk}: the app can change the system communication route")
    # ZIP placement and ELF alignment are independent checks.
    subprocess.run(["zipalign", "-c", "-P", "16", "4", apk], check=True)
    target = Path(os.environ.get("CARGO_TARGET_DIR", "target"))
    with ZipFile(apk) as archive:
        if any(name.startswith("assets/separation/") or name.endswith(".pt") for name in archive.namelist()):
            raise SystemExit(f"{apk}: unexpected desktop weights")
        model = archive.getinfo("assets/neri.bin")
        if model.compress_type != ZIP_STORED:
            raise SystemExit(f"{apk}: cannot map compressed Neri weights")
        digest = sha256()
        with archive.open(model) as stream:
            while chunk := stream.read(1024 * 1024):
                digest.update(chunk)
        if digest.hexdigest() != "e059a8652c291a32d9cf7d8bbc7f97a504ef65eb1b50ad548ea5c9342a2b8634":
            raise SystemExit(f"{apk}: incorrect Neri weights")
        print(f"{apk} verified Neri Ultra v5")
        if archive.read("assets/timbre.onnx") != Path("public/models/timbre.onnx").read_bytes():
            raise SystemExit(f"{apk}: missing or corrupt native timbre classifier")
        for name in archive.namelist():
            if name.startswith("lib/") and name.endswith(".so"):
                with archive.open(name) as stream:
                    check_elf(stream, name)
        print(f"{apk} verified 16 KiB ZIP and ELF alignment")
        libs = [p for p in archive.namelist() if p.endswith("/libstvorhy_lib.so")]
        if not libs:
            raise SystemExit(f"{apk}: missing native library")
        for lib in libs:
            abi = lib.split("/")[1]
            for native in ("libstvorhy_capture.so", "libonnxruntime.so", "libonnxruntime4j_jni.so"):
                if f"lib/{abi}/{native}" not in archive.namelist():
                    raise SystemExit(f"{apk}: missing {native}")
            arch = {"arm64-v8a": "aarch64", "x86_64": "x86_64"}[abi]
            build = target / f"{arch}-linux-android/release/build"
            binary = archive.read(lib)
            for method in ("loadNeri", "runNeri"):
                symbol = f"Java_com_ggobp_stvorhy_SeparationService_{method}"
                if symbol.encode() not in binary:
                    raise SystemExit(f"{apk}: missing JNI method {method}")
            if b"/separation/neri." in binary:
                raise SystemExit(f"{apk}: desktop weights in WebView assets")
            missing = expected_assets()
            # The cache can contain several builds. Only accept complete Brotli
            # streams present in this APK, not a filename or a partial prefix.
            for file in build.glob("stvorhy*/**/out/tauri-codegen-assets/*"):
                if file.suffix not in {
                    ".js",
                    ".bin",
                    ".css",
                    ".wasm",
                    ".mjs",
                    ".onnx",
                    ".txt",
                    ".wav",
                    ".webm",
                    ".mxl",
                }:
                    continue
                data = file.read_bytes()
                try:
                    digest = sha256(brotli.decompress(data)).hexdigest()
                except brotli.error:
                    continue
                path = missing.get(digest)
                if path and ("/" + path).encode() in binary and data in binary:
                    del missing[digest]
            if missing:
                raise SystemExit(
                    f"{apk} ({abi}) missing or corrupt: {', '.join(missing.values())}"
                )
            print(
                f"{apk} ({abi}) verified the UI, Japanese dictionary, take exports, audio runtimes, lesson recordings, scores, film and models"
            )


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python3 tests/android_assets.py RELEASE.apk [...]")
    for apk in sys.argv[1:]:
        check(apk)
