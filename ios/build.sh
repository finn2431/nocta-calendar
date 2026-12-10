#!/usr/bin/env bash
# Builds the Nocta iPad app. Installs and launches it when an iPad is connected.
# Personal settings live in an untracked .nocta.env:
#   NOCTA_TEAM=XXXXXXXXXX
#   NOCTA_DEVICE=<device-identifier>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ -f "$ROOT/.nocta.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.nocta.env"
  set +a
fi

DEVICE="${NOCTA_DEVICE:-}"
TEAM="${NOCTA_TEAM:-}"

if [ -z "$TEAM" ]; then
  TEAM="$(
    security find-certificate -c "Apple Development" -p 2>/dev/null \
      | openssl x509 -noout -subject 2>/dev/null \
      | sed -n 's/.*OU=\([A-Z0-9]*\).*/\1/p' \
      | head -1 || true
  )"
fi

if [ -z "$TEAM" ]; then
  echo "No Apple development team found." >&2
  echo "Set NOCTA_TEAM (and optionally NOCTA_DEVICE) in .nocta.env." >&2
  exit 1
fi

if [ -z "$DEVICE" ]; then
  DEVICE="$(
    xcrun devicectl list devices 2>/dev/null \
      | grep -i ipad \
      | grep -oE '[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}' \
      | head -1 || true
  )"
fi

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "▸ Installing xcodegen…"
  brew install xcodegen
fi

cd "$ROOT/ios"
xcodegen generate

if [ -n "$DEVICE" ]; then
  DESTINATION=(-destination "id=$DEVICE")
  echo "▸ Building for ${DEVICE}…"
else
  DESTINATION=(-destination "generic/platform=iOS")
  echo "▸ No iPad connected — building for a generic device…"
fi

xcodebuild \
  -project Nocta.xcodeproj \
  -scheme Nocta \
  -configuration Release \
  "${DESTINATION[@]}" \
  -derivedDataPath build \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM" \
  build

APP="$ROOT/ios/build/Build/Products/Release-iphoneos/Nocta.app"

if [ -z "$DEVICE" ]; then
  echo "✓ Built $APP"
  echo "Connect and unlock an iPad, then run this again to install."
  exit 0
fi

echo "▸ Installing…"
if ! xcrun devicectl device install app --device "$DEVICE" "$APP"; then
  echo
  echo "Built, but the iPad is offline or locked. Unlock it and run this again."
  exit 0
fi

echo "▸ Launching…"
xcrun devicectl device process launch --device "$DEVICE" com.nocta.calendar.ios || {
  echo
  echo "Installed. The launch only failed because the iPad is locked or the"
  echo "developer profile is not trusted yet. Unlock the iPad and open Nocta."
  echo "If iOS still complains: Settings → General → VPN & Device Management →"
  echo "your Apple Development certificate → Trust."
  exit 0
}
