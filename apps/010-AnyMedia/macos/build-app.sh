#!/bin/zsh
# Builds AnyMedia.app and puts it in the Applications folder, or the one given.
# The app runs the program from this project folder, so changes to it need no new build.
set -e
here="${0:A:h}"
target="${1:-/Applications}/AnyMedia.app"
work=$(mktemp -d)
app="$work/AnyMedia.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$work/AnyMedia.iconset"

command -v swiftc >/dev/null || { print -u2 '需要 Xcode 命令列工具。請先執行：xcode-select --install'; exit 1 }
swiftc -swift-version 5 -parse-as-library -O -target "$(uname -m)-apple-macos14.0" -o "$app/Contents/MacOS/AnyMedia" "$here/AnyMedia.swift"
swift "$here/icon.swift" "$work/AnyMedia.iconset"
iconutil -c icns -o "$app/Contents/Resources/AnyMedia.icns" "$work/AnyMedia.iconset"

plist="$app/Contents/Info.plist"
set_key() { plutil -insert "$1" "$2" "$3" "$plist" }
plutil -create xml1 "$plist"
set_key CFBundleIdentifier -string local.anymedia
set_key CFBundleName -string AnyMedia
set_key CFBundleExecutable -string AnyMedia
set_key CFBundleIconFile -string AnyMedia
set_key CFBundlePackageType -string APPL
set_key CFBundleShortVersionString -string 0.1.0
set_key CFBundleDevelopmentRegion -string zh-Hant
set_key LSMinimumSystemVersion -string 14.0
set_key NSHighResolutionCapable -bool true
set_key NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}'
set_key AnyMediaProject -string "${here:h}"
codesign --force --sign - "$app"

# Put in place whole, over an earlier copy of this app only.
if [[ -e "$target" && "$(plutil -extract CFBundleIdentifier raw "$target/Contents/Info.plist" 2>/dev/null)" != local.anymedia ]]; then
  print -u2 "$target 是別的程式，沒有取代它。"
  exit 1
fi
ditto "$app" "$target"
print "已安裝：$target"
