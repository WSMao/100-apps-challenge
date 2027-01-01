# AnyMedia

> 在自己的 Mac 上下載影片：不限數量與畫質，先挑好要的片段再下載。

[![Status](https://img.shields.io/badge/Status-In%20Progress-ffb020.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS-111827.svg)]()

---

## 核心痛點與特色 (Why AnyMedia?)

1. **下載限制多**：市面工具常限制下載數量與畫質。AnyMedia 在本機執行，不設這些限制。
2. **只要其中幾段**：常見做法是整支抓下來再用剪輯軟體處理。AnyMedia 可預覽、標記多段後直接下載。
3. **資料留在本機**：不需帳號，紀錄與檔案都在自己的電腦。

---

## 使用者指南 (User Guide)

從「應用程式」打開 AnyMedia（首次使用請先完成[安裝](#安裝macos)）。

### 下載整支影片
1. 貼上影片網址，會自動讀取；自己輸入的網址請按 Enter 讀取。
2. 選畫質後按「下載影片」。讀取後雙擊標題可以修改，檔名會跟著用新標題。不等讀取完也能直接按，會用預設畫質下載整支，並留在首頁等你貼下一支。
3. 檔案存成 QuickTime 能播放的 MP4；網站只提供 VP9、AV1 等格式時（例如 Instagram 的 1080p），下載後會自動轉檔，預設放在 `~/Downloads/AnyMedia`；同名檔案會加上編號，不覆蓋。

首頁的「查看支援的網站」列出已實際下載測試成功的網站；其他網站也可以貼上網址試試。需要登入的影片無法下載。Threads 只支援不用登入就能看的貼文；一篇有多支影片時，只下載第一支。

### 剪輯後再下載
貼上網址後就是剪輯畫面。時間軸上只有要保留的部分，剪掉一段，後面的會自動靠攏。

1. 滑鼠移到時間軸上，畫面會跟著變（「滑過預覽」，按 `S` 開關）；這時從滑鼠的位置剪和播放，關閉時從白線的位置。
2. 按 `Q` 裁掉左邊、`W` 裁掉右邊、`⌘B` 分割、`⌫` 刪除這段，`⌘Z` 復原。按 `?` 可看全部快捷鍵。
3. 按住 `⌘` 點選可以選多個片段，或從時間軸周圍的空白處拖曳框選，再一起刪除或拖動；滑鼠側滾輪或雙指開合縮放時間軸，`⇧` 加滾輪左右捲動。
4. 拖動片段可以換順序，拖動片段兩側可以調整長度；拖動上方的刻度會移動白線。
5. 只想去掉片頭片尾時，在右側的「去頭」「去尾」填秒數，無法預覽的影片同樣適用。
6. 剩下多段時，可選「接成一支影片」或「每段各存一支」。取消「輸出聲音」會存成沒有聲音的影片。

YouTube 的播放器最快 2 倍，更快的順放與倒帶會改成連續跳格，畫面不如一般播放順暢。

### 管理下載與檔案
- 可連續送出多個下載，依序排隊。右上角的「下載項目」會顯示進行中的數量與進度，點開可看全部下載項目。
- 進行中的排在最上面，各有進度條，並寫出正在下載、剪輯或轉檔（只有下載時有速度），可取消；失敗時顯示原因並可重試。
- 下方是已完成的下載，點標題會開啟來源網頁，點檔案路徑會直接開啟影片，「開啟檔案位置」會在 Finder 顯示它，重新啟動後仍保留。每一項都可單獨「移除紀錄」，「清除全部」會先詢問；兩者都只清掉紀錄，影片檔案會保留。
- 標題列的「設定」可改預設畫質（原本是 1080p）；影片沒有這個畫質時，改用較低畫質中最高的。直式影片以短邊計算，1080×1920 也是 1080p。
- 點首頁或下載按鈕上方的「儲存位置」可選資料夾；也可以在「設定」的「輸出資料夾」輸入完整路徑。
- 「設定」的「裁切模式」：「精準」用 Mac 的影片晶片重新編碼（不能用時改用一般編碼，較慢），切在指定時間，輸出 H.264（超過 8 位元的來源為 HEVC）；「快速」不重新編碼，起訖點可能偏移數秒，也不會轉檔，部分影片 QuickTime 可能無法播放。
- 「設定」的「多格移動」可設定 `⇧←` `⇧→` 一次移動幾個影格或幾秒。
- 標題列的「設定」可為檔名加上前綴、後綴、下載日期與「自動增量編號」，也可填寫標題取代影片原本的標題（只影響檔名；剪輯頁雙擊改過的標題優先），例如 `2026-12-24 旅行-影片標題 1.mp4`；編號從 1 開始，每下載完成一支加 1，關閉後再勾選會從 1 重新開始。設定從下一個開始的下載起生效。
- 「設定」的「標題語言」決定標題與檔名的語言（預設繁體中文）；網站沒有該語言的標題時，使用網站提供的標題。

請僅下載你有權保存的內容，並自行確認來源網站的服務條款。不支援 DRM 保護的內容。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)

- **Frontend**：React + TypeScript + Vite
- **Local Service**：Node.js
- **Engines**：`yt-dlp`、`ffmpeg`

### 架構概要 (Architecture Overview)

```text
瀏覽器介面（預覽、時間軸、下載佇列）
   ▼
本機服務（僅接受本機連線）
   ▼
yt-dlp / ffmpeg
   ▼
本機檔案（影片、紀錄、設定）
```

### 本機開發與建置 (Getting Started)

#### 安裝（macOS）

需要 [Homebrew](https://brew.sh)、Node.js 22.18 以上、pnpm，以及 `yt-dlp` 與 `ffmpeg`。

```bash
brew install node pnpm yt-dlp ffmpeg
git clone https://github.com/WSMao/100-apps-challenge.git
cd 100-apps-challenge/apps/010-AnyMedia
pnpm install
```

#### 啟動

安裝成 Mac 應用程式（需要 macOS 14 以上與 Xcode 命令列工具），之後從「應用程式」或 Spotlight 打開 AnyMedia：

```bash
pnpm app
```

App 執行的是這個資料夾裡的程式，搬動資料夾後要再執行一次。關閉視窗就會結束 App；還有下載沒完成時會留在背景繼續，按 ⌘Q 才會停止。程式更新後要結束再打開才會生效。

也可以不安裝，用指令啟動：

```bash
pnpm build && pnpm start    # 建置後開啟 http://127.0.0.1:4910
```

缺少 `yt-dlp` 或 `ffmpeg` 時，頁面下方會顯示安裝指令。

#### 更新 yt-dlp

網站改版可能讓讀取失敗，此時請更新 `yt-dlp`，不需要改動 AnyMedia。目前版本顯示在頁面下方。

```bash
brew upgrade yt-dlp         # 若不是用 Homebrew 安裝，請改用當初安裝方式的更新指令
```

#### 開發

```bash
pnpm dev                    # 開發模式：http://127.0.0.1:5173（介面與本機服務同一個行程）
pnpm test                   # Vitest（本機服務 API）與 Playwright（瀏覽器流程）
pnpm typecheck
```

紀錄與設定存在 `~/Library/Application Support/AnyMedia`。頁面上儲存過的輸出資料夾優先於 `ANYMEDIA_OUTPUT_DIR`。

連接埠、預設輸出資料夾、紀錄存放位置與 `yt-dlp`、`ffmpeg` 路徑可在 `.env` 調整（見 [.env.example](./.env.example)）。測試以假的執行檔取代外部工具（瀏覽器測試另用 `ffmpeg` 產生測試影片），不會連到任何網站；真實網站需手動驗收，下載成功後才加入 `src/supportedSites.ts`。

### 程式結構

| 位置 | 內容 |
| :--- | :--- |
| `server/` | 本機服務。`requestHandler.ts` 是 HTTP API，`downloads.ts` 管理下載佇列（取消、重試），`childProcess.ts` 執行工作中的外部工具（取消時連同其子行程結束），`store.ts` 保存紀錄與設定，`outputFolder.ts` 檢查使用者選的資料夾，`clip.ts` 以 `ffmpeg` 裁切與合併片段，`ytDlp.ts` 負責以 `yt-dlp` 解析與下載影片，`tools.ts` 檢查外部工具與版本，`localOnly.ts` 判斷請求來源 |
| `server/mediaRelay.ts` | 網站不給內嵌時轉送影片檔。只轉送解析時取得的單一 MP4 / WebM 檔（不處理 HLS / DASH），只連公開網路位址 |
| `server/plugins/` | 給 `yt-dlp` 的外掛，補上它不支援的網站（目前是 Threads）。Threads 改版而失效時，要改這裡的 `threads.py`，更新 `yt-dlp` 沒有用 |
| `server/folderPicker.ts` | 以 `osascript` 開啟 macOS 選擇資料夾的視窗 |
| `src/editor/` | 剪輯畫面。`clips.ts` 是時間軸的純邏輯（剪、移動、拉長、換算成下載片段），`useEditor.ts` 讓時間軸與播放器同步並管理復原，`useFilm.ts` 取得底片條的小圖 |
| `src/preview/` | 預覽播放器；剪輯畫面透過 `PlayerHandle` 播放與定位 |
| `shared/api.ts` | 介面與服務共用的資料型別 |
| `shared/clip.ts` | 片段的時間解析與驗證（純邏輯） |
| `src/` | React 介面 |
| `tests/` | `unit/` 測片段與時間軸的邏輯；`service/` 由 HTTP API 測試（裁切用真實 `ffmpeg`）；`e2e/` 為瀏覽器流程 |

產品規格見 [docs/PRD.md](./docs/PRD.md)。
