#!/usr/bin/env bash
# Rebuild the offline worker codec from the exact Zstd sources in Cargo's
# cache. Uses Zig 0.15.2 as a standalone wasm32 C compiler. No host imports.
set -euo pipefail
cd "$(dirname "$0")"
archive=zstd-sys-2.2.0+zstd.1.6.0
crate=("${CARGO_HOME:-$HOME/.cargo}"/registry/cache/index.crates.io-*/"$archive.crate")
echo "c3f4089cda6dda4dc43c43dd9f8964140064fd2f752f3da46c3a483c3c175160  ${crate[0]}" | sha256sum -c -
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -xf "${crate[0]}" -C "$tmp" "$archive/zstd"
lib="$tmp/$archive/zstd/lib"
headers=$(dirname "$(realpath "$(command -v zig)")")/lib/libc/include
zig cc -target wasm32-wasi -nostdlib -mbulk-memory -Wl,--no-entry -Wl,--export-memory -Wl,-z,stack-size=524288 -O3 -flto -DNDEBUG -Wl,--strip-all \
  -isystem "$headers/wasm-wasi-musl" -isystem "$headers/generic-musl" \
  -DZSTD_DEPS_MALLOC "-DZSTD_malloc(s)=NULL" "-DZSTD_calloc(n,s)=NULL" "-DZSTD_free(p)=((void)0)" \
  -DZSTD_DISABLE_ASM -DZSTD_LEGACY_SUPPORT=0 -DZSTD_STRIP_ERROR_STRINGS -DZSTD_NO_TRACE \
  -DZSTD_EXCLUDE_{BTULTRA,BTOPT,BTLAZY2,LAZY2,LAZY,GREEDY,DFAST}_BLOCK_COMPRESSOR \
  -I"$lib" codec.c "$lib"/{common,compress,decompress}/*.c \
  -o "$tmp/song-codec.wasm"
node -e 'let m = new WebAssembly.Module(require("fs").readFileSync(process.argv[1]))
const imports=WebAssembly.Module.imports(m); if(imports.length) throw Error(JSON.stringify(imports))' "$tmp/song-codec.wasm"
install -m 0644 "$tmp/song-codec.wasm" ../../src/song-codec.wasm
