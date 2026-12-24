"""Compare Cargo release profiles on the actual Tauri asset validator, isolated from app builds."""

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from time import perf_counter

root = Path("src-tauri").resolve()
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    (folder / "src").mkdir()
    shutil.copyfile(root / "asset_cache.rs", folder / "src/asset_cache.rs")
    shutil.copyfile("Cargo.lock", folder / "Cargo.lock")
    (folder / "Cargo.toml").write_text("""[package]
name="cache-profile"
edition="2024"
version="0.0.0"
[dependencies]
blake3="1"
brotli-decompressor="6"
[profile.release]
panic="abort"
strip=true
opt-level=3
""")
    (folder / "src/main.rs").write_text("""mod asset_cache;
use std::{path::Path, time::Instant};
fn main() {
    let dir = Path::new("stvorhy/job/out/tauri-codegen-assets");
    std::fs::create_dir_all(dir).unwrap();
    let _ = asset_cache::previous_build(dir);
    asset_cache::seed_assets(dir, Path::new("seed")).unwrap();
    assert!(dir.read_dir().unwrap().count() > 0);
    for _ in 0..6 {
        let start = Instant::now();
        asset_cache::check_asset_cache(dir).unwrap();
        println!("ms {}", start.elapsed().as_secs_f64() * 1000.);
    }
}
""")
    # Only previously built, public runtime modules. No source recordings.
    seed = folder / "seed"
    seed.mkdir()
    for directory in sorted(
        Path("target/release/build/stvorhy").glob("*/out/tauri-codegen-assets")
    ):
        for path in directory.glob("*.wasm"):
            shutil.copyfile(path, seed / path.name)
        if list(seed.iterdir()):
            break
    assert list(seed.iterdir()), "Run the desktop release build first"
    for lto, units in (("false", 16), ("off", 16), ("thin", 4), ("fat", 1)):
        env = dict(
            os.environ,
            CARGO_PROFILE_RELEASE_LTO=lto,
            CARGO_PROFILE_RELEASE_CODEGEN_UNITS=str(units),
            CARGO_TARGET_DIR=str(folder / "target"),
        )
        start = perf_counter()
        subprocess.run(
            ["cargo", "build", "--offline", "--release", "-j2"],
            env=env,
            cwd=folder,
            check=True,
        )
        elapsed = perf_counter() - start
        exe = folder / "target/release/cache-profile"
        result = subprocess.check_output([exe], cwd=folder, text=True)
        times = [float(l[3:]) for l in result.splitlines() if l.startswith("ms ")]
        print(
            json.dumps(
                {
                    "lto": lto,
                    "units": units,
                    "compile": elapsed,
                    "size": exe.stat().st_size,
                    "files": len(list(seed.iterdir())),
                    "ms": times,
                }
            ),
            flush=True,
        )
