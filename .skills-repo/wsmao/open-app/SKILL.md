---
name: open-app
description: 建置、安裝並打開 100 Apps Challenge 的某個專案（macOS、iOS、網頁）最新版。使用者明確要求啟動、打開、安裝或更新某個 app 時使用。
---

# open-app

只在使用者這次明確要求時執行。不要排程、不要掛 hook、開發完成後也不要自動安裝。

所有邏輯都在 `~/.local/bin/100-apps/open-app`（使用者自己也能在終端機執行）。

1. 使用者沒說是哪個專案時，先跑 `open-app list`，讓使用者選。
2. 跑 `open-app <編號> --dry-run`，確認版本與方式；版本是開發分支時，回報時要說出來。
3. 跑 `open-app <編號> [mac|ios|web]`。建置可能超過兩分鐘，把 timeout 設 600000。
   - 未指定平台時用第一個支援的平台（Flutter 是 mac）。使用者提到手機才用 `ios`。
4. 回報：打開了哪個版本、裝在哪裡或網址，以及任何警告。

## 行為

- 預設抓最新版：專案主分支（本機與 origin 取較新）；主分支沒有程式時用開發分支。要指定版本加 `--ref`。
- mac：裝進 `/Applications`，舊版丟垃圾桶。只取代 bundle id 相同的 app。
- ios：裝到已配對的 iPhone。失敗時**不要**叫使用者移除手機上的 app，先看錯誤原因。
- web：背景啟動伺服器並開瀏覽器；停止用 `open-app stop <編號>`。
- `.env`、`*.xcconfig` 從各工作目錄帶入建置快取 `~/Library/Caches/100-apps/`；不要把內容印出來。
- 有 `update-<id>-<AppName>` 的專案（mac）交給該指令處理，它會先備份資料。

## 失敗時

讀 `~/Library/Caches/100-apps/<專案>/build-<平台>.log`。是指令本身的問題就修 `open-app`；是專案程式的問題就回報，不要順手改專案。
