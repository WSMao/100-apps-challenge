#!/usr/bin/env bash
set -euo pipefail

APPLE_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MAC_PKG="$APPLE_ROOT/VritingMac"
SECRETS_FILE="$APPLE_ROOT/Secrets.xcconfig"

if [[ -d "/Applications/Xcode.app/Contents/Developer" ]]; then
  export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"
fi

# Resolve GEMINI_API_KEY from gitignored apple/Secrets.xcconfig or environment
RESOLVED_API_KEY="${GEMINI_API_KEY:-}"
if [[ -z "$RESOLVED_API_KEY" && -f "$SECRETS_FILE" ]]; then
  RESOLVED_API_KEY="$(grep -E '^[[:space:]]*GEMINI_API_KEY[[:space:]]*=' "$SECRETS_FILE" | head -n 1 | cut -d'=' -f2- | xargs || true)"
fi

cd "$MAC_PKG"
swift build -c release --disable-sandbox

APP_BUNDLE="$APPLE_ROOT/build/Vriting.app"
CONTENTS="$APP_BUNDLE/Contents"
mkdir -p "$CONTENTS/MacOS"
mkdir -p "$CONTENTS/Resources"

cp "$MAC_PKG/.build/release/Vriting" "$CONTENTS/MacOS/Vriting"
cp "$MAC_PKG/Resources/Info.plist" "$CONTENTS/Info.plist"

if [[ -n "$RESOLVED_API_KEY" && "$RESOLVED_API_KEY" != "your_gemini_api_key_here" ]]; then
  /usr/libexec/PlistBuddy -c "Set :GEMINI_API_KEY $RESOLVED_API_KEY" "$CONTENTS/Info.plist"
else
  /usr/libexec/PlistBuddy -c "Set :GEMINI_API_KEY ''" "$CONTENTS/Info.plist"
  printf 'Note: Built Vriting.app without GEMINI_API_KEY. Copy apple/Secrets.xcconfig.example to apple/Secrets.xcconfig to inject your key.\n'
fi

codesign --force --deep --sign - "$APP_BUNDLE"
touch "$APP_BUNDLE"
printf 'Built %s\n' "$APP_BUNDLE"
