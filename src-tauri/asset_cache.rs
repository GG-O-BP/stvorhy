use std::{
    fs, io,
    path::{Path, PathBuf},
};

// Tauri writes compressed assets straight to their final cache paths. If a
// build was interrupted, the next build can silently embed a partial stream.
pub fn check_asset_cache(cache: &Path) -> io::Result<()> {
    println!("cargo:rerun-if-changed={}", cache.display());
    if !cache.try_exists()? {
        return Ok(());
    }
    for entry in fs::read_dir(cache)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let path = entry.path();
        let mut stream = io::BufReader::with_capacity(128 * 1024, fs::File::open(&path)?);
        let valid = if reusable(&path) {
            valid_asset(&path, &mut stream)
        } else {
            brotli_decompressor::BrotliDecompress(&mut stream, &mut io::sink()).is_ok()
        };
        if !valid {
            drop(stream);
            println!(
                "cargo:warning=Regenerating corrupt asset {}",
                path.display()
            );
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

// tauri-codegen 2.8.1 keys compressed assets by BLAKE3 of the uncompressed
// bytes. Only copy large static files. A stale version has a different key and
// cannot be selected by the code generator. Never link writable caches.
fn reusable(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|s| s.to_str()),
        Some("onnx" | "wasm" | "wav" | "webm" | "bin" | "woff2")
    )
}

fn valid_asset(path: &Path, input: &mut impl io::Read) -> bool {
    let mut hash = blake3::Hasher::new();
    brotli_decompressor::BrotliDecompress(input, &mut hash).is_ok()
        && path.file_stem().and_then(|s| s.to_str()) == Some(hash.finalize().to_hex().as_str())
}

pub fn seed_assets(cache: &Path, seed: &Path) -> io::Result<()> {
    fs::create_dir_all(cache)?;
    let mut count = 0;
    for entry in fs::read_dir(seed)? {
        let entry = entry?;
        let path = entry.path();
        let dst = cache.join(entry.file_name());
        if !entry.file_type()?.is_file() || !reusable(&path) || dst.try_exists()? {
            continue;
        }
        // Check the exact bytes to be installed, even if the source build
        // is still writing them. The temporary name is never used by Tauri.
        let tmp = dst.with_extension("partial");
        let mut from = fs::File::open(path)?;
        let mut to = fs::File::create_new(&tmp)?;
        io::copy(&mut from, &mut to)?;
        drop(to);
        let mut reader = io::BufReader::with_capacity(128 * 1024, fs::File::open(&tmp)?);
        let valid = valid_asset(&dst, &mut reader);
        drop(reader);
        if valid {
            fs::rename(tmp, dst)?;
            count += 1;
        } else {
            fs::remove_file(tmp)?;
        }
    }
    println!("cargo:info=Reused {count} verified binary assets");
    Ok(())
}

// A change to a build dependency can give the same package a new OUT_DIR.
// Look only under Cargo's package-specific directory, never another crate.
pub fn previous_build(cache: &Path) -> Option<PathBuf> {
    let builds = cache.ancestors().nth(3)?;
    if builds.file_name()? != "stvorhy" {
        return None;
    }
    fs::read_dir(builds)
        .ok()?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
        .map(|entry| entry.path().join("out/tauri-codegen-assets"))
        .filter(|path| path != cache && path.is_dir())
        .max_by_key(|path| path.metadata().and_then(|m| m.modified()).ok())
}
