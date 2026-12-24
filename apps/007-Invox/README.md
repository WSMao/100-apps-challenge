# Invox

> 零雲端成本的台灣發票掃描與即時建表工具——原生梯形校正、免費本機 QR／OCR 辨識、區網雙端同步校對，一鍵寫入 Google Sheets 並產出整批 PDF 電子存檔。

[![Status](https://img.shields.io/badge/Status-Device%20Testing-amber.svg)]()
[![Platform](https://img.shields.io/badge/Platform-iOS%20%7C%20macOS-blue.svg)]()
[![License](https://img.shields.io/badge/License-MIT-blue.svg)]()

---

## 核心痛點與特色 (Why this App?)

1. **告別手打發票與雲端訂閱費**：以台灣電子發票雙 QR Code 解析與系統免費本機 OCR 關鍵字提取為核心，零伺服器費用、零 API 開銷，辨識缺漏即時點擊手補。
2. **Apple Notes 等級掃描與 PDF 歸檔**：手機端直接調用系統原生文件掃描器自動尋邊與梯形校正，整批作業完成後一鍵合併匯出多頁 PDF（可選擇於頁眉印出辨識摘要，方便 `Ctrl+F` 查帳）。
3. **需要時用自備金鑰的 AI 補辨識**：本機辨識不足時，可用自己的 Google Gemini 或 OpenAI API Key 補辨識；不設定就完全不呼叫。
4. **自定義欄位與 Google Sheets 即時同步**：提供設定頁自選／排序要擷取與寫入的欄位，透過 Google 登入（`drive.file` 最小權限）按確認即刻寫入 Google Sheets。
5. **手機獨立＋區網雙端協作**：外出可由手機獨立完成掃描、核對與匯出；在辦公室同區網下，手機專責拍照、梯形校正與本機辨識並瞬間傳圖至 Mac，由電腦端排入待確認佇列進行大螢幕核對、寫入 Google Sheets 與批次匯出 PDF。

---

## 使用者指南 (User Guide)

### 快速開始（Phase 1 MVP）
1. **登入與欄位設定**：使用 Google 帳號登入並建立／選擇目標試算表，在設定頁勾選要擷取的發票欄位順序。
2. **邊掃邊對**：
   - **手機獨立模式**：用 iOS 手機掃描發票（自動梯形校正）→ 檢視確認視窗 → 點擊修正或直接按確認寫入 Google Sheets。
   - **手機＋電腦協作模式**：電腦端顯示一次性配對 QR Code 由手機掃碼連線 → 手機連續掃描並即時傳送校正圖檔與辨識結果至電腦 → 電腦端依序在確認視窗核對並寫入 Google Sheets。
3. **批次管理與 PDF 存檔**：在批次管理中改名、排序篩選、重新開啟舊批次，或多選合併匯出單一 PDF（可切換是否顯示辨識摘要頁眉）。
4. **AI 補辨識（選用）**：到設定頁填入 API Key 後，可對單張發票以文字或圖片重新辨識。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)
- **Framework**：Flutter（單一程式碼庫；Phase 1 為 iOS + macOS；Windows、Android 之後再做）
- **Native Scanning & OCR**：iOS `VisionKit`（自動尋邊與梯形校正）+ `Vision`（繁中本機 OCR & QR Code）；macOS `Vision`（本機 OCR）
- **LAN Sync**：本機區網 WebSocket 雙向同步與點對點圖檔傳輸
- **Export & Integration**：Google Sheets API / Google Drive API（`drive.file` 非敏感權限）、PDF 合併生成

### 架構概要 (Architecture Overview)

```text
Layer 4: Presentation & Review UI (掃描、雙端同步確認視窗、欄位設定、批次管理)
   ▲
Layer 3: Sync & Export Services (區網 WebSocket、Google Sheets API、合併 PDF 生成；選用的 Gemini／OpenAI API器)
   ▲
Layer 2: Recognition Engine (台灣電子發票 QR 解碼、關鍵字規則引擎、欄位映射)
   ▲
Layer 1: Platform Bridges & Local Store (iOS VisionKit/Vision 原生橋接、本機暫存)
```

### 專案文件索引
- 產品需求文件：[docs/PRD.md](./docs/PRD.md)
- UI 互動設計原型：[docs/design/invox-wireframe-prototype.html](./docs/design/invox-wireframe-prototype.html)
- 領域術語表：[GLOSSARY.md](./GLOSSARY.md)
- 架構決策紀錄：[docs/adr/](./docs/adr/)

### 本機開發與建置 (Getting Started)
需要 Flutter（Dart 3.14 以上）與 Xcode。先複製環境檔並填入 Google Cloud Console 取得的 OAuth 憑證：

```bash
cp .env.example .env
```

```bash
flutter pub get
```

```bash
flutter run -d macos --dart-define-from-file=.env
```

iOS 實機請先以 `flutter devices` 查出裝置代號，再執行 `flutter run -d <裝置代號> --dart-define-from-file=.env`。

測試：

```bash
flutter test
```
