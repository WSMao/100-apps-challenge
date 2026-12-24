#!/bin/zsh
# Run by AnyMedia.app: prepares what is missing, then becomes the local service.
# The app waits for the line with the address; what goes to stderr is shown when it fails.
cd "${0:A:h:h}" || exit 1
# An app started from Finder gets a bare PATH, without Homebrew and pnpm.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/Library/pnpm"

fail() { print -ru2 -- "$1"; exit 1 }

for tool in node pnpm; do
  command -v $tool >/dev/null || fail "找不到 $tool。請在終端機執行：brew install $tool"
done

port=$(node --input-type=module -e "import { loadConfig } from './server/config.ts'; console.log(loadConfig().port)") ||
  fail '無法讀取設定。請確認 Node.js 是 22.18 以上版本。'
url="http://127.0.0.1:$port"
if curl -s -m 2 "$url" | grep -q '<title>AnyMedia</title>'; then
  print "AnyMedia 已啟動：$url"
  exit 0
fi

[[ -d node_modules ]] || pnpm install --frozen-lockfile >&2 || fail '安裝套件失敗，請檢查網路後再試。'
# Building takes most of the start, so only when the page changed since the last time.
sources=(src shared index.html package.json vite.config.ts)
if [[ ! -f dist/index.html || -n "$(find $sources -newer dist/index.html -print -quit)" ]]; then
  built=$(pnpm build 2>&1) || fail "$built"$'\n建置失敗。請在專案資料夾執行 pnpm install 後再試。'
fi
exec node server/main.ts
