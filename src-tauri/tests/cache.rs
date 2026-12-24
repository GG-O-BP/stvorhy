#[path = "../asset_cache.rs"]
mod asset_cache;

use asset_cache::{check_asset_cache, previous_build, seed_assets};
use std::{fs, io, path::Path};

fn put(dir: &Path, payload: &[u8], ext: &str) -> io::Result<String> {
    let name = format!("{}.{ext}", blake3::hash(payload));
    let mut file = fs::File::create(dir.join(&name))?;
    brotli::BrotliCompress(&mut &payload[..], &mut file, &Default::default())?;
    Ok(name)
}

#[test]
fn reuse_only_complete_matching_binary_assets() -> io::Result<()> {
    let root = std::env::temp_dir().join(format!("stvorhy-cache-{}", std::process::id()));
    fs::create_dir(&root)?;
    let seed = root.join("stvorhy/old/out/tauri-codegen-assets");
    let cache = root.join("stvorhy/new/out/tauri-codegen-assets");
    fs::create_dir_all(&seed)?;
    assert_eq!(previous_build(&cache).as_ref(), Some(&seed));
    let model = put(&seed, b"model", "onnx")?;
    let binary = put(&seed, b"module", "wasm")?;
    let skipped = put(&seed, b"script", "js")?;
    fs::copy(seed.join(&binary), seed.join("wrong.onnx"))?;
    fs::write(seed.join("truncated.webm"), [0x1b])?;
    seed_assets(&cache, &seed)?;
    assert_eq!(fs::read_dir(&cache)?.count(), 2);
    assert!(!cache.join(skipped).exists());
    fs::write(cache.join(&model), [])?;
    fs::copy(seed.join(&model), cache.join(&binary))?;
    check_asset_cache(&cache)?;
    assert_eq!(fs::read_dir(&cache)?.count(), 0);
    seed_assets(&cache, &seed)?;
    check_asset_cache(&cache)?;
    assert_eq!(fs::read_dir(&cache)?.count(), 2);
    assert_eq!(fs::read(cache.join(&model))?, fs::read(seed.join(model))?);
    fs::remove_dir_all(root)
}
