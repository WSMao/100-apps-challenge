# `006-Delphin`

> 專為重度閱讀者與英語學習者打造的跨平台（macOS / iOS）無干擾語境查詞、本地 OCR、自建詞庫與 FSRS 智慧生字卡系統。

[![Status](https://img.shields.io/badge/Status-In%20Progress-amber.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS%2015%2B%20%7C%20iOS%2018%2B-blue.svg)]()
[![License](https://img.shields.io/badge/License-MIT-green.svg)]()

---

## 核心痛點與特色 (Why this App?)

1. **零干擾心流取詞**：告別切換視窗與手動打字——在 macOS 上支援 `Option` + Hover 單字秒查、反白 + `Option` 長句解析、App 黑名單防誤觸，以及無法選字場景的本地區域截圖 OCR（Apple Vision）。
2. **毫秒級零設定查詞引擎**：結合「自建詞庫 → 內建開源離線詞庫（繁中＋KK 音標）→ Cloudflare Workers 雲端快取代理」三層管線，無需設定 API Key、離線可查且 P95 < 300ms。
3. **專屬自建詞庫與語境累積**：支援手動收錄領域專有名詞與自訂詞句（單詞/句、音標、解釋、例句）；重複查詞自動依詞形還原合併為單一生字卡並累積多筆原始上下文。
4. **原生跨端同步與科學記憶**：採用 SwiftUI + SwiftData + CloudKit 實現免登入自動同步，並內建 FSRS（Free Spaced Repetition Scheduler）間歇性重複複習排程。

---

## 使用者指南 (User Guide)

### 快速開始（Phase 1）
1. **macOS 常駐取詞**：啟動 Delphin 後常駐於 Menu Bar；按住 `Option` 懸停於英文單字即刻彈出查詞卡片，長句可反白選取後按 `Option` 查詢，或使用快捷鍵框選螢幕進行本地 OCR 取詞。
2. **建立自建詞庫與生字卡**：點擊卡片上的「加入生字卡」自動收錄上下文與釋義，並可隨時在「自建詞庫」介面輸入特殊專有名詞（單詞/句、音標、解釋、例句）。
3. **跨裝置 FSRS 複習**：所有生字卡與自建詞庫透過 Apple ID / CloudKit 自動同步至 iOS 端，支援零碎時間滑卡複習、Share Sheet 取詞與 PDF / 網頁閱讀查詞。

> 完整產品規格請參閱 [PRD.md](file:///Users/wsmao/.gemini/antigravity/worktrees/100%20Apps%20Challenge/006-Delphin/apps/006-Delphin/docs/PRD.md)。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)
- **Apple Native UI**：Swift 6 + SwiftUI（macOS 15+ / iOS 18+）
- **Persistence & Sync**：SwiftData + CloudKit（Private Database）
- **System Frameworks**：macOS Accessibility API (`AXUIElement`)、Apple Vision Framework（本地 OCR）、`AVSpeechSynthesizer`、`PDFKit`、`WKWebView`
- **Spaced Repetition**：FSRS（Pure Swift Core）
- **Cloud Cache Proxy**：Cloudflare Workers + KV（TypeScript）

### 架構概要 (Architecture Overview)

```text
Layer 4: Platform Shells
  ├── macOS App (Menu Bar + Floating Popup + Region OCR + Main Window, Direct DMG)
  └── iOS App (Flashcard Review + Share Sheet + Live Text + PDF/Web Reader, App Store)
   ▲
Layer 3: DelphinCore (Shared Swift Package)
  ├── Dictionary Pipeline (Custom Dictionary → Offline SQLite → Cloud Proxy Client)
  ├── Pronunciation Service (Cached Audio → AVSpeechSynthesizer Fallback)
  └── FSRS Scheduler & Lemmatizer (Pure Deterministic Domain Logic)
   ▲
Layer 2: Local Persistence & Sync
  └── SwiftData @Model (Flashcard, ContextEntry, CustomEntry, ReviewLog) + CloudKit
   ▲
Layer 1: Edge Proxy Backend (proxy/)
  └── Cloudflare Workers + KV (Dictionary Enrichment, Audio/Example Cache, Phase 2/3 AI Gateway)
```

### 本機開發與建置 (Getting Started)

> 本專案目前處於初始化與規格定稿階段，建置腳本將於實作階段補齊：

```text
# 1. 複製環境變數範例（供雲端代理與開發測試使用）
cp apps/006-Delphin/.env.example apps/006-Delphin/.env

# 2. Swift Core 單元測試（實作後啟用）
swift test --package-path apps/006-Delphin/Packages/DelphinCore

# 3. Cloudflare Workers 代理本地開發（實作後啟用）
cd apps/006-Delphin/proxy && pnpm install && pnpm dev
```
