#!/usr/bin/env bash
# 跑完 e2e 後，把代表性截圖壓成 JPEG 放進 docs/screenshots/（全部原始 PNG 在 screenshots/，不入版控）。
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf docs/screenshots && mkdir -p docs/screenshots
for n in 01-empty 02-drawing 04-stretch 06-workbench-iso 07-workbench-front 07-workbench-top 08-workbench-bom 09-rolling-shelf \
  10-connect-mode 12-brackets-front 14-narrow 16-brace 20-simrig-iso 20-simrig-front 20-simrig-side 20-simrig-top 20-panel-caster-iso 20-eight-corners-iso 20-braced-iso; do
  sips -s format jpeg -s formatOptions 70 "screenshots/chromium-$n.png" --out "docs/screenshots/$n.jpg" >/dev/null
done
for n in 06-workbench-iso 20-simrig-iso; do
  sips -s format jpeg -s formatOptions 70 "screenshots/webkit-$n.png" --out "docs/screenshots/safari-$n.jpg" >/dev/null
done
du -sh docs/screenshots
