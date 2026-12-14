"""Assemble portable web and accompanying source archives, excluding user data."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

output = Path("release")
output.mkdir(exist_ok=True)
common = "launch.cmd launch.sh README.md MODELS.md MODELS.sha256 docs vendor/yt-dlp"
web = common + " dist tools/server.mjs tools/youtube.mjs"
source = (
    common
    + " .gitignore .prettierrc.json .taurignore Cargo.lock Cargo.toml index.html package.json package-lock.json public src src-tauri styles.css tests tools tsconfig.json vite.config.ts"
)
skip = {
    ".gradle",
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
                    or file.is_symlink()
                    or not file.is_file()
                    or file.is_relative_to("public/runtime")
                    or file.name == "tauri.conf.json"
                    and "assets" in file.parts
                ):
                    continue
                z.write(file, Path("Stvorhy") / file)
        print(name, len(z.namelist()))
