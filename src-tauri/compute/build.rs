fn main() {
    const CODEC: &str = "../../tools/song-codec/codec.c";
    println!("cargo:rerun-if-changed={CODEC}");
    let mut build = cc::Build::new();
    for path in std::env::var("DEP_ZSTD_INCLUDE").unwrap().split(';') {
        build.include(path);
    }
    build.file(CODEC).compile("stvorhy_codec");
}
