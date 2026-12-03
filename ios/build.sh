#!/usr/bin/env bash
# Builds the Nocta iPad app, installs it on the connected device and launches it.
# Free (personal) developer profiles expire after 7 days — re-run this to refresh.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEVICE="${NOCTA_DEVICE:-00008101-000A718402A3A01E}"
TEAM="${NOCTA_TEAM:-7U2JN264AG}"

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "▸ Installing xcodegen…"
  brew install xcodegen
fi

cd "$ROOT/ios"
xcodegen generate

echo "▸ Building for ${DEVICE}…"
xcodebuild \
  -project Nocta.xcodeproj \
  -scheme Nocta \
  -configuration Release \
  -destination "id=$DEVICE" \
  -derivedDataPath build \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM" \
  build

APP="$ROOT/ios/build/Build/Products/Release-iphoneos/Nocta.app"
echo "▸ Installing…"
xcrun devicectl device install app --device "$DEVICE" "$APP"

echo "▸ Launching…"
xcrun devicectl device process launch --device "$DEVICE" com.nocta.calendar.ios || {
  echo
  echo "Installed. The launch only failed because the iPad is locked or the"
  echo "developer profile is not trusted yet. Unlock the iPad and open Nocta."
  echo "If iOS still complains: Settings → General → VPN & Device Management →"
  echo "\"Apple Development: finn.appleid.mail@gmail.com\" → Trust."
  exit 0
}
