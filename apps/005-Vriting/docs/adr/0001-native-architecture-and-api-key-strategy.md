# ADR 0001: 原生多平台架構、Local-First 儲存與 Gemini API Key 安全管理策略

- **Status**: Accepted
- **Date**: 2026-12-10
- **App**: `005-Vriting`

## Context

`005-Vriting` 是一款對標 Typeless 的跨平台語音轉結構化文字工具，目標涵蓋 macOS（MVP 優先）、iOS（含系統輸入法 Keyboard Extension）、Windows 與 Android。核心需求包含：
1. macOS 需攔截獨立 `Fn` 鍵（`CGEventTap`）、於螢幕底部顯示不搶奪焦點的浮動波形提示區（`NSPanel`），並偵測游標焦點進行全域貼上（`AXUIElement` + `CGEvent`）。
2. iOS 需提供 Keyboard Extension 讓使用者在任何 App 內啟動聽寫（受限於 Apple 對 Keyboard Extension 的嚴格記憶體上限與麥克風權限限制）。
3. 開發者希望統一由專案方提供 Gemini API 額度，避免終端使用者在 MVP 階段自行申請 Key，同時必須嚴格遵守資安規範（禁止將真實憑證 Commit 至 Git）。

## Decisions

### 1. 各平台原生 + 共用核心包（Native-per-Platform Monorepo）
- 在 `apps/005-Vriting/apple/` 建立單一 Xcode Workspace，共用 Swift Package `CoreKit`（錄音、Gemini Multimodal API、Prompt 管理、儲存抽象層），同時支援 **macOS Menu Bar App（MVP）** 與後續 **iOS Host App + Keyboard Extension**。
- 放棄 Tauri / Flutter 作為 macOS + iOS 主力，原因為該類系統層高度依賴 `CGEventTap`、`NSPanel`、`AXUIElement` 與 iOS Keyboard Extension 記憶體限制，跨平台框架仍需大量原生橋接且無法打包進 iOS 鍵盤擴充。
- 未來擴充 `windows/`、`android/` 時各自以原生技術實作系統層與 UI，並共用 `docs/` 規格與雲端同步介面。

### 2. Local-First 資料儲存與跨平台同步預留
- MVP 階段採用本機優先（SQLite / SwiftData）儲存歷史紀錄與多組 Prompt / 偏好設定。
- 透過 Repository / Storage Adapter 抽離儲存介面，未來四端同步時統一對接 **Supabase（Auth + Postgres）**，避免綁死單一平台雲端（如 iCloud / CloudKit）。

### 3. 語音轉結構化管線
- 錄音完成後直接傳送音訊至 **Google Gemini Multimodal Interactions API**（預設 `gemini-4-hydrogen`，設定頁可調整模型），一步完成語音辨識、語意糾錯與結構化輸出。

### 4. API Key 管理策略（方案 A 優先，保留方案 B 遷移路徑）
- **MVP 採用方案 A（本機 `Secrets.xcconfig` 編譯注入）**：
  - 將真實 `GEMINI_API_KEY` 置於被 `.gitignore` 排除的 `apple/Secrets.xcconfig`（Repo 僅保存 `Secrets.xcconfig.example` 與 `.env.example`）。
  - 適用於開發者本人與受信任裝置的 MVP 實測，具備最低延遲（直連 Google）與零伺服器維運成本。
- **公開分發前切換方案 B（Backend Proxy，未實現但已預留）**：
  - 若未來將測試版或正式版分發給外部使用者，**不得**將真實 Key 編譯進客戶端執行檔（避免被反組譯或封包攔截盜刷）。
  - 屆時應建置輕量 **Cloudflare Worker（或 Supabase Edge Function）Proxy**，將 `GEMINI_API_KEY` 存於伺服器端環境變數並加上 Rate Limit / Auth 驗證；客戶端僅需將 `CoreKit` 的 API Endpoint 指向該 Proxy 即可無痛切換。

## Consequences

- **正面影響**：macOS MVP 能以最低成本、最高系統整合度快速啟動，且 `CoreKit` 可直接複用於 iOS 階段；資安邊界清晰，不會發生金鑰外洩至 Git 的風險。
- **後續注意**：在正式對外發布二進位檔或 TestFlight 前，必須完成方案 B（Cloudflare Worker Proxy）的建置與切換。
