#!/usr/bin/env bash
# Test-only MIDI source for a disposable emulator. No app key or network access.
set -euo pipefail
bin="${ANDROID_HOME:?}/build-tools/36.0.0"
jar="$ANDROID_HOME/platforms/android-36/android.jar"
here="$(cd "$(dirname "$0")" && pwd)"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir "$out/classes"
"$bin/aapt" package -f -M "$here/AndroidManifest.xml" -S "$here/res" -I "$jar" -F "$out/base.apk"
javac --release 8 -cp "$jar" -d "$out/classes" "$here/LessonKeys.java"
"$bin/d8" --lib "$jar" --min-api 24 --output "$out" "$out"/classes/app/stvorhy/miditest/*.class
(cd "$out" && "$bin/aapt" add base.apk classes.dex)
"$bin/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
export QA_PIN
QA_PIN=$(openssl rand -hex 12)
keytool -genkeypair -keystore "$out/test.jks" -alias test -storepass:env QA_PIN \
    -keyalg RSA -keysize 2048 -dname "CN=Emulator test" -validity 1
"$bin/apksigner" sign --ks "$out/test.jks" --ks-pass env:QA_PIN \
    --out "${1:?output path for test APK}" "$out/aligned.apk"
