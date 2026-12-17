#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MACOS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

CONFIG="debug"
SHOULD_OPEN=1

for arg in "$@"; do
  case "$arg" in
    --release) CONFIG="release" ;;
    --no-open) SHOULD_OPEN=0 ;;
    *)
      echo "Usage: $0 [--release] [--no-open]" >&2
      exit 1
      ;;
  esac
done

export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

echo "Building DelphinMac ($CONFIG)..."
swift build --package-path "$MACOS_DIR" -c "$CONFIG" --product DelphinMac

BIN_DIR="$(swift build --package-path "$MACOS_DIR" -c "$CONFIG" --show-bin-path)"
EXECUTABLE="$BIN_DIR/DelphinMac"
APP_DIR="$MACOS_DIR/.build/Delphin.app"

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$EXECUTABLE" "$APP_DIR/Contents/MacOS/DelphinMac"
cp "$MACOS_DIR/Config/Info.plist" "$APP_DIR/Contents/Info.plist"
if [[ -f "$MACOS_DIR/Config/AppIcon.icns" ]]; then
  cp "$MACOS_DIR/Config/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
fi

# Copy SwiftPM resource bundles (including DelphinCore's bundled offline SQLite dictionary)
shopt -s nullglob
for bundle in "$BIN_DIR"/*.bundle; do
  cp -R "$bundle" "$APP_DIR/Contents/Resources/"
done
shopt -u nullglob

# Ad-hoc sign with a stable identifier so macOS TCC attributes permissions to Delphin
codesign --force --deep --sign - --identifier "com.wsmao.delphin.macos" "$APP_DIR"

echo "Built bundle: $APP_DIR"

if [[ "$SHOULD_OPEN" -eq 1 ]]; then
  echo "Launching Delphin.app..."
  open -n "$APP_DIR"
fi
