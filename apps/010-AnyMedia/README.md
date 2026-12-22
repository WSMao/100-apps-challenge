# AnyMedia

> 在自己的 Mac 上下載影片：不限數量與畫質，先挑好要的片段再下載。

[![Status](https://img.shields.io/badge/Status-Planning-ffb020.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS-111827.svg)]()

---

## 核心痛點與特色 (Why AnyMedia?)

1. **下載限制多**：市面工具常限制下載數量與畫質。AnyMedia 在本機執行，不設這些限制。
2. **只要其中幾段**：常見做法是整支抓下來再用剪輯軟體處理。AnyMedia 可預覽、標記多段後直接下載。
3. **資料留在本機**：不需帳號，紀錄與檔案都在自己的電腦。

---

## 使用者指南 (User Guide)

> 目前為規劃階段，以下是預定流程，尚未實作。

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

尚未建立可執行的程式。產品規格見 [docs/PRD.md](./docs/PRD.md)。
