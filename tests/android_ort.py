"""Use a temporary dex and the app's Android AAR, only on a named offline AVD."""

import json
import os
import re
import secrets
import shutil
import subprocess
import sys
from argparse import ArgumentParser
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile


def compile_test(sdk, aar, tmp, abi):
    android = sdk / "platforms/android-37.2/android.jar"
    with ZipFile(aar) as z:
        jar = Path(z.extract("classes.jar", tmp))
        for lib in ("libonnxruntime.so", "libonnxruntime4j_jni.so"):
            with z.open(f"jni/{abi}/{lib}") as src, (tmp / lib).open("wb") as dst:
                shutil.copyfileobj(src, dst)
    subprocess.run(
        [
            "javac",
            "--release",
            "11",
            "-cp",
            os.pathsep.join(map(str, (jar, android))),
            "-d",
            tmp,
            "tests/AndroidOrt.java",
        ],
        check=True,
    )
    subprocess.run(
        [
            sdk / "build-tools/37.0.0/d8",
            "--min-api",
            "29",
            "--lib",
            android,
            "--output",
            tmp,
            jar,
            tmp / "AndroidOrt.class",
        ],
        check=True,
    )


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("serial")
    parser.add_argument("--avd", required=True)
    parser.add_argument("--aar", type=Path, required=True)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--models", nargs="+")
    parser.add_argument(
        "--providers",
        nargs="+",
        choices=["cpu", "cpu2", "xnnpack"],
        default=["cpu", "xnnpack", "cpu2"],
    )
    args = parser.parse_args()
    models = {p.stem: p for p in sorted(Path("public/models").glob("*.onnx"))}
    if not re.fullmatch(r"emulator-[0-9]+", args.serial) or not args.avd:
        parser.error("Only a named local emulator is supported")
    names = args.models or list(models)
    if (
        args.runs < 1
        or not set(names) <= models.keys()
        or not all(
            re.fullmatch("[a-z0-9_-]+", n) and not models[n].is_symlink() for n in names
        )
    ):
        parser.error("Choose bundled ONNX models and at least one warm run")

    def adb(*command, timeout=120):
        return subprocess.check_output(
            ["adb", "-s", args.serial, *command], text=True, timeout=timeout
        ).strip()

    def verify():
        if (
            adb("emu", "avd", "name").splitlines()[0] != args.avd
            or adb("shell", "getprop", "ro.kernel.qemu") != "1"
            or adb("shell", "settings", "get", "global", "airplane_mode_on") != "1"
            or adb("shell", "settings", "get", "global", "wifi_on") != "0"
        ):
            parser.error("Use the specified disposable offline AVD")

    verify()
    abi = adb("shell", "getprop", "ro.product.cpu.abi")
    if abi not in ("x86_64", "arm64-v8a"):
        parser.error("A 64-bit AVD is required")
    dest = "/data/local/tmp/stvorhy-ort-" + secrets.token_hex(8)
    failed = 0
    with TemporaryDirectory() as work:
        tmp = Path(work)
        compile_test(Path(os.environ["ANDROID_HOME"]), args.aar, tmp, abi)
        verify()
        adb("shell", "mkdir", dest)
        try:
            adb("push", tmp / "classes.dex", *sorted(tmp.glob("*.so")), dest + "/")
            adb("shell", "chmod", "0444", dest + "/classes.dex")
            for i, name in enumerate(names):
                order = (
                    args.providers[i % len(args.providers) :]
                    + args.providers[: i % len(args.providers)]
                )
                adb("push", models[name], dest + "/input.onnx")
                out = adb(
                    "shell",
                    "CLASSPATH=" + dest + "/classes.dex",
                    "LD_LIBRARY_PATH=" + dest,
                    "app_process",
                    "/system/bin",
                    "AndroidOrt",
                    dest + "/input.onnx",
                    name,
                    str(args.runs),
                    ",".join(order),
                    timeout=900,
                )
                rows = [
                    json.loads(line[4:])
                    for line in out.splitlines()
                    if line.startswith("ORT ")
                ]
                if [r["provider"] for r in rows] != order:
                    raise RuntimeError(out[-500:])
                for row in rows:
                    print(json.dumps(dict(abi=abi, **row)), flush=True)
                    if row.get("error") or row.get("changed"):
                        failed += 1
        finally:
            verify()
            adb("shell", "rm", "-rf", dest)
    return int(failed > 0)


if __name__ == "__main__":
    sys.exit(main())
