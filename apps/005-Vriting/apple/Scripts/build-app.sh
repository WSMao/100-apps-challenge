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
if [[ -f "$MAC_PKG/Resources/AppIcon.icns" ]]; then
  cp "$MAC_PKG/Resources/AppIcon.icns" "$CONTENTS/Resources/AppIcon.icns"
fi

if [[ -n "$RESOLVED_API_KEY" && "$RESOLVED_API_KEY" != "your_gemini_api_key_here" ]]; then
  /usr/libexec/PlistBuddy -c "Set :GEMINI_API_KEY $RESOLVED_API_KEY" "$CONTENTS/Info.plist"
else
  /usr/libexec/PlistBuddy -c "Set :GEMINI_API_KEY ''" "$CONTENTS/Info.plist"
  printf 'Note: Built Vriting.app without GEMINI_API_KEY. Copy apple/Secrets.xcconfig.example to apple/Secrets.xcconfig to inject your key.\n'
fi

SIGN_IDENTITY="${VRITING_CODESIGN_IDENTITY:-}"
if [[ -z "$SIGN_IDENTITY" ]]; then
  IDENTITIES="$(security find-identity -v -p codesigning 2>/dev/null || true)"
  if echo "$IDENTITIES" | grep -q '"Vriting Local Dev"'; then
    SIGN_IDENTITY="Vriting Local Dev"
  else
    DEV_CERT="$(echo "$IDENTITIES" | sed -n 's/.*"\(Apple Development: [^"]*\)".*/\1/p' | head -n 1 || true)"
    if [[ -n "$DEV_CERT" ]]; then
      SIGN_IDENTITY="$DEV_CERT"
    else
      SIGN_IDENTITY="-"
    fi
  fi
fi

if [[ "$SIGN_IDENTITY" == "-" ]]; then
  printf 'Note: Signing Vriting.app with ad-hoc signature (-). Create a self-signed "Vriting Local Dev" Code Signing cert in Keychain Access so macOS Accessibility permission persists across rebuilds.\n'
else
  printf 'Signing Vriting.app with identity: %s\n' "$SIGN_IDENTITY"
fi

codesign --force --deep --sign "$SIGN_IDENTITY" "$APP_BUNDLE"
touch "$APP_BUNDLE"
printf 'Built %s\n' "$APP_BUNDLE"
