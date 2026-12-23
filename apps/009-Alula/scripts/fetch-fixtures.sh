#!/usr/bin/env bash
# 下載未標示授權、因此不入版控的公開樣本（僅供本機回歸測試）。
set -euo pipefail
dir="$(cd "$(dirname "$0")/.." && pwd)/fixtures/samples/external"
mkdir -p "$dir"
base="https://raw.githubusercontent.com/yuling0320/maycad-mcp/4c3485a476eb1d17eaeb6f6f4d82845e0f19d7be/examples"
for f in frame-600x400x500.scene frame-600x400x500-generated.scene frame-edited.scene; do
  curl -fsSL "$base/$f" -o "$dir/$f"
done
ls -l "$dir"
