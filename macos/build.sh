#!/usr/bin/env bash
# Builds Nocta.app from the Swift package and ad-hoc signs it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PKG="$ROOT/macos"
APP="$ROOT/build/Nocta.app"

cd "$PKG"
echo "▸ Building Nocta (release)…"
swift build -c release

BIN="$PKG/.build/release/Nocta"
if [ ! -f "$BIN" ]; then
  echo "Build produced no binary at $BIN" >&2
  exit 1
fi

echo "▸ Assembling app bundle…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/Nocta"
cp "$PKG/Info.plist" "$APP/Contents/Info.plist"
if [ -f "$PKG/Resources/AppIcon.icns" ]; then
  cp "$PKG/Resources/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
fi
printf 'APPL????' > "$APP/Contents/PkgInfo"

echo "▸ Signing (ad-hoc)…"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || {
  echo "Ad-hoc signing failed" >&2
  exit 1
}

echo "▸ Verifying…"
codesign --verify --deep --strict "$APP"
echo "✓ $APP"
