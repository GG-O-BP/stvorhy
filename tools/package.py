"""Assemble portable web and accompanying source archives, excluding user data."""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--output", type=Path, default=Path("release"))
parser.add_argument(
    "--local-research",
    action="store_true",
    help="Include restricted model packs only in a private research archive",
)
args = parser.parse_args()
packs = Path("dist/runtime/engines")
restricted = [n for n in ("game", "zipa-ns", "songformer", "gt") if (packs / n).exists()]
if restricted and not args.local_research:
    parser.error(
        "Restricted model packs in dist: " + ", ".join(restricted)
        + ". Rebuild without them for distribution. See DISTRIBUTION.md."
    )
output = args.output
output.mkdir(parents=True, exist_ok=True)
common = "launch.cmd launch.sh LICENSE DISTRIBUTION.md README.md README.ja.md README.en.md MODELS.md MODELS.sha256 docs vendor/yt-dlp"
web = common + " dist tools/server.mjs tools/local-engine.mjs tools/local-engine.py tools/youtube.mjs tools/byte-range.mjs"
source = (
    common
    + " .gitignore .prettierrc.json .prettierignore .taurignore Cargo.lock Cargo.toml index.html processing.html package.json package-lock.json public src src-tauri styles.css tests tools tsconfig.json vite.config.ts"
)
skip = {
    ".gradle",
    ".cxx",
    ".externalNativeBuild",
    ".kotlin",
    ".tauri",
    "build",
    "generated",
    "jniLibs",
    "__pycache__",
    "schemas",
    "local.properties",
    "tauri.properties",
    "tauri.settings.gradle",
    "tauri.build.gradle.kts",
    "proguard-tauri.pro",
    "key.properties",
    "keystore.properties",
}
for name, items in (("Web", web), ("Source", source)):
    with ZipFile(
        output / f"Stvorhy-{name}.zip", "w", compression=ZIP_DEFLATED, compresslevel=5
    ) as z:
        for item in items.split():
            path = Path(item)
            for file in [path] if path.is_file() else sorted(path.rglob("*")):
                if (
                    set(file.parts) & skip
                    or file.suffix.lower()
                    in {".jks", ".keystore", ".p12", ".pem", ".key"}
                    or file.name.startswith(".env")
                    or file.is_symlink()
                    or not file.is_file()
                    or file.is_relative_to("public/runtime")
                    or file.name == "tauri.conf.json"
                    and "assets" in file.parts
                ):
                    continue
                z.write(file, Path("Stvorhy") / file)
        print(name, len(z.namelist()))
