#!/usr/bin/env bash
# Builds the Nocta Android APK without Gradle: aapt2 + javac + d8 + apksigner.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-36.1.0}"
PLATFORM_JAR="$SDK/platforms/android-36/android.jar"
JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"

AAPT2="$SDK/build-tools/$BUILD_TOOLS/aapt2"
D8="$SDK/build-tools/$BUILD_TOOLS/d8"
ZIPALIGN="$SDK/build-tools/$BUILD_TOOLS/zipalign"
APKSIGNER="$SDK/build-tools/$BUILD_TOOLS/apksigner"
JAVAC="$JAVA_HOME/bin/javac"
KEYTOOL="$JAVA_HOME/bin/keytool"

OUT="$ROOT/build/android"
# Stable signing key outside the wiped build dir. Losing this means Android
# refuses updates over an installed copy.
KEYSTORE="${NOCTA_KEYSTORE:-$HOME/.config/nocta/android.keystore}"

for tool in "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER" "$JAVAC" "$KEYTOOL"; do
  if [ ! -x "$tool" ]; then
    echo "Missing build tool: $tool" >&2
    exit 1
  fi
done

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"
cd "$ROOT/android"

echo "▸ Linking resources…"
"$AAPT2" compile --dir res -o "$OUT/res.zip"
"$AAPT2" link \
  -o "$OUT/base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest AndroidManifest.xml \
  "$OUT/res.zip" \
  --java "$OUT/gen" \
  --min-sdk-version 26 \
  --target-sdk-version 34 \
  --version-code 3 \
  --version-name 1.2

echo "▸ Compiling Java…"
find src "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
"$JAVAC" --release 11 \
  -classpath "$PLATFORM_JAR" \
  -encoding UTF-8 \
  -d "$OUT/classes" \
  @"$OUT/sources.txt"

echo "▸ Dexing…"
"$D8" --lib "$PLATFORM_JAR" --min-api 26 --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class' | sort)

echo "▸ Packaging…"
cd "$OUT"
zip -j base.apk dex/classes.dex >/dev/null
"$ZIPALIGN" -f 4 base.apk aligned.apk

mkdir -p "$(dirname "$KEYSTORE")"
if [ ! -f "$KEYSTORE" ]; then
  echo "▸ Creating signing key…"
  "$KEYTOOL" -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storetype PKCS12 \
    -storepass android \
    -keypass android \
    -alias nocta \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Nocta, OU=Calendar, O=Nocta, L=Berlin, C=DE" >/dev/null 2>&1
fi

echo "▸ Signing…"
"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias nocta \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --min-sdk-version 26 \
  --out nocta.apk \
  aligned.apk >/dev/null

"$APKSIGNER" verify nocta.apk
echo "✓ $OUT/nocta.apk"
ls -lh "$OUT/nocta.apk"
