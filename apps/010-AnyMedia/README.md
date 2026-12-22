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

> 開發中。目前可做到第 1 步的「貼網址看影片資訊」（標題、縮圖、長度、可用畫質）與站內預覽（播放、定位、目前時間）；剪輯與下載尚未實作。

1. 貼上影片網址並預覽。
2. 在時間軸標記一段或多段，或手動輸入時間。
3. 選畫質與輸出方式（合併或分段），下載到指定資料夾。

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

需要 Node.js 22.18 以上、pnpm，以及 `yt-dlp`（macOS：`brew install yt-dlp`）。

```bash
pnpm install
pnpm dev                    # 開發模式：http://127.0.0.1:5173（介面與本機服務同一個行程）
pnpm build && pnpm start    # 建置後執行：http://127.0.0.1:4910
pnpm test                   # Vitest（本機服務 API）與 Playwright（瀏覽器流程）
pnpm typecheck
```

連接埠與 `yt-dlp` 路徑可在 `.env` 調整（見 [.env.example](./.env.example)）。瀏覽器測試用 `ffmpeg` 產生測試影片。測試以假的 `yt-dlp` 取代外部工具，不會連到任何網站；YouTube 與 XVideos 需手動驗收。

### 程式結構

| 位置 | 內容 |
| :--- | :--- |
| `server/` | 本機服務。`requestHandler.ts` 是 HTTP API，`ytDlp.ts` 是唯一呼叫 `yt-dlp` 的地方，`localOnly.ts` 判斷請求來源 |
| `server/mediaRelay.ts` | 網站不給內嵌時轉送影片檔。只轉送解析時取得的單一 MP4 / WebM 檔（不處理 HLS / DASH），只連公開網路位址 |
| `src/preview/` | 預覽播放器；其他元件透過 `PlayerHandle` 取得目前時間與定位 |
| `shared/api.ts` | 介面與服務共用的資料型別 |
| `src/` | React 介面 |
| `tests/` | `service/` 由 HTTP API 測試；`e2e/` 為瀏覽器流程 |

產品規格見 [docs/PRD.md](./docs/PRD.md)。
