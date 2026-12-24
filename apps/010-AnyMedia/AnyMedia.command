#!/bin/zsh
# 在 Finder 點兩下：啟動 AnyMedia 並打開瀏覽器。關掉這個視窗就會停止。
cd "${0:A:h}" || exit 1
# Where Homebrew and pnpm install, in case the shell's own settings leave them out.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/Library/pnpm"

fail() {
  print -r -- "
⚠️  $1"
  read -sk '?按任意鍵關閉…'
  exit 1
}

for tool in node pnpm; do
  command -v $tool >/dev/null || fail "找不到 $tool。請先執行：brew install $tool"
done

port=$(node --input-type=module -e "import { loadConfig } from './server/config.ts'; console.log(loadConfig().port)") ||
  fail '無法讀取設定。請確認 Node.js 是 22.18 以上版本。'
url="http://127.0.0.1:$port"
running() { curl -s -m 2 "$url" | grep -q '<title>AnyMedia</title>' }

if running; then
  print "AnyMedia 已經在執行，直接打開 $url"
  open "$url"
  exit 0
fi

print '準備中，第一次會比較久…'
[[ -d node_modules ]] || pnpm install --frozen-lockfile || fail '安裝套件失敗，請檢查網路後再試。'
# Its output matters only when it fails.
built=$(pnpm build 2>&1) || { print -r -- "$built"; fail '建置失敗。請執行 pnpm install 後再試。' }

# Opens the page as soon as the service answers.
{ repeat 60; do running && open "$url" && break; sleep 0.5; done } &
opener=$!

print '關掉這個視窗，或按 Ctrl+C，就會停止 AnyMedia。\n'
node server/main.ts
code=$?
kill $opener 2>/dev/null
(( code == 0 )) || fail "AnyMedia 停止了。如果上面寫 EADDRINUSE，表示 $port 已被其他程式使用，可在 .env 改用別的 ANYMEDIA_PORT。"
