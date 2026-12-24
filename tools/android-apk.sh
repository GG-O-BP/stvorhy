#!/usr/bin/env bash
# Build a release APK without producing an unused staticlib and rlib for Android.
# Tauri still configures Rust, compiles the app, links the .so and runs Gradle.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  x86_64|aarch64) arch=$1 ;;
  *) echo "Usage: bash tools/android-apk.sh aarch64|x86_64" >&2; exit 2 ;;
esac
if [[ $# != 1 ]]; then echo "Build one ABI at a time" >&2; exit 2; fi
export STVORHY_REAL_CARGO
STVORHY_REAL_CARGO=$(type -P cargo)
export STVORHY_ANDROID_TARGET="$arch-linux-android"
export STVORHY_MANIFEST="$PWD/src-tauri/Cargo.toml"
staging=$(mktemp -d)
trap 'rm -f "$staging/cargo"; rmdir "$staging"' EXIT
cat > "$staging/cargo" <<'CARGO'
#!/usr/bin/env bash
set -euo pipefail
# Only change the known Tauri invocation. Forward probes, other packages and
# any new command shape unchanged. Arguments remain an array, including paths.
if [[ ${1:-} == build && ${2:-} == --package && ${3:-} == stvorhy &&
      ${4:-} == --manifest-path && ${5:-} == "$STVORHY_MANIFEST" &&
      ${6:-} == --target && ${7:-} == "$STVORHY_ANDROID_TARGET" &&
      " $* " == *" --lib "* && " $* " == *" --release "* ]]; then
  shift
  exec "$STVORHY_REAL_CARGO" rustc --crate-type cdylib "$@"
fi
exec "$STVORHY_REAL_CARGO" "$@"
CARGO
chmod 700 "$staging/cargo"
export PATH="$staging:$PATH"
node_modules/.bin/tauri android build --apk --split-per-abi -t "$arch"
