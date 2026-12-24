mod asset_cache;

use asset_cache::{check_asset_cache, previous_build, seed_assets};
use std::{env, io, path::PathBuf};

fn main() -> io::Result<()> {
    if env::var("PROFILE").as_deref() == Ok("release") {
        let cache = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("tauri-codegen-assets");
        check_asset_cache(&cache)?;
        println!("cargo:rerun-if-env-changed=STVORHY_MODEL_CACHE");
        let seed = env::var_os("STVORHY_MODEL_CACHE")
            .map(PathBuf::from)
            .or_else(|| previous_build(&cache));
        if let Some(seed) = seed
            && let Err(error) = seed_assets(&cache, &seed)
        {
            println!("cargo:warning=Skipping optional model cache: {error}");
        }
    }
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap();
    if target_os == "android" {
        // Keep the 16 KiB ELF layout explicit across NDK versions. APK zip alignment cannot realign ELF segments.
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
