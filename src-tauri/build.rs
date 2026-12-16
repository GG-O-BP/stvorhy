use std::{env, fs, io, path::PathBuf};

// Tauri writes compressed assets straight to their final cache paths. If a
// build was interrupted, the next build can silently embed a partial stream.
fn check_asset_cache() -> io::Result<()> {
    let cache = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("tauri-codegen-assets");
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
        let bytes = fs::read(&path)?;
        if brotli_decompressor::BrotliDecompress(&mut bytes.as_slice(), &mut io::sink()).is_err() {
            println!(
                "cargo:warning=Regenerating corrupt asset {}",
                path.display()
            );
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

fn main() -> io::Result<()> {
    if env::var("PROFILE").as_deref() == Ok("release") {
        check_asset_cache()?;
    }
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap();
    if target_os == "android" {
        // NDK r27 defaults to 4 KiB. APK zip alignment cannot realign ELF segments.
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,common-page-size=16384");
    }
    if target_os == "windows" && env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu") {
        // The desktop executable uses the rlib. Auto-exporting the cdylib's
        // Rust symbols can exceed the PE export ordinal limit in MinGW.
        println!("cargo:rustc-link-arg-cdylib=-Wl,--exclude-all-symbols");
    }
    if target_os == "linux" {
        println!("cargo:rerun-if-changed=src/keyboard.c");
        cc::Build::new().file("src/keyboard.c").compile("stvkeys");
    }
    tauri_build::build();
    Ok(())
}
