# 005-Vriting

> 一鍵口述、結構化輸出：將雜亂跳躍的語音思緒即時轉化為條理分明的文字，直接貼入游標位置或存於剪貼簿與歷史紀錄。

[![Status](https://img.shields.io/badge/Status-Planning-amber.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20iOS%20%7C%20Windows%20%7C%20Android-blue.svg)]()
[![License](https://img.shields.io/badge/License-MIT-blue.svg)]()

---

## 核心痛點與特色 (Why Vriting?)

1. **從「逐字聽寫」進化為「結構化表達」**：傳統語音輸入只做逐字轉錄，遇到口誤、跳躍思考或中英夾雜時仍需手動大幅修改；Vriting 直接透過多模態 LLM 理解語意、自動糾錯並依指定 Prompt 整理為條列式、Mail 或高品質 AI Prompt。
2. **極致零打斷的桌面體驗（macOS MVP）**：常駐右上角 Menu Bar，透過單按 `Fn` 鍵在任何應用程式中啟動/結束聽寫，搭配螢幕底部無焦點浮動波形提示區（Pill Overlay），結束後自動偵測游標焦點貼上，無焦點則自動存入剪貼簿。
3. **可客製化的多場景 Prompt 系統**：內建預設結構化 Prompt（自動帶入偏好語言），並支援自訂多組背景 Prompt，錄音期間可於浮動條快速切換。
4. **Local-First 與完整歷史留存**：每次聽寫結果皆自動保存於本機歷史紀錄列表並支援單鍵複製，確保口述內容永不遺失；儲存層預留跨平台雲端同步介面（未來支援 Supabase 四端同步）。

---

## 使用者指南 (User Guide)

### 快速開始（macOS MVP 規劃）
1. **常駐啟動**：開啟 Vriting 後，應用程式常駐於右上角 Menu Bar（不佔用 Dock 空間）。
2. **開始 / 結束聽寫**：在任意輸入情境按下 `Fn` 鍵（或自訂快捷鍵）啟動聽寫，螢幕底部正中央將顯示即時波形提示區；再次按下 `Fn` 鍵結束聽寫並進行 AI 整理（按 `Esc` 可取消）。
3. **自動貼上與歷史紀錄**：AI 整理完成後，若有文字游標焦點將自動貼入（並可選擇保留或還原原剪貼簿）；若無焦點則自動複製到剪貼簿。所有結果皆可於點擊 Menu Bar Icon 開啟的主視窗中查看與一鍵複製。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)
- **Apple Platforms (`apple/`)**：Swift + SwiftUI，單一 Xcode Workspace 共用 `CoreKit`（先完成 macOS Menu Bar App MVP，後續共用擴充 iOS Host App + Keyboard Extension）
- **AI Pipeline**：Google Gemini Multimodal API（預設 `gemini-2.5-flash`，直接傳送音訊進行理解與結構化輸出）
- **Local Storage**：SQLite / SwiftData（Local-First 抽象介面，預留未來對接 Supabase 跨平台同步）
- **Future Platforms**：`windows/`、`android/`（共用 `docs/` 規格與雲端資料層）

### 架構概要 (Architecture Overview)

```text
apps/005-Vriting/
├── apple/                  # Xcode Workspace (macOS App, iOS App + Keyboard Extension)
│   ├── CoreKit/            # 共用 Swift Package：錄音、Gemini API、Prompt 管理、Storage 介面
│   └── Secrets.xcconfig.example
├── docs/                   # 產品規格 (PRD.md)、名詞表 (GLOSSARY.md) 與架構決策 (adr/)
├── app-manifest.json       # Challenge Showcase 資料驅動清單
├── .env.example            # 環境變數範本
└── README.md
```

### 本機開發與建置 (Getting Started)

> 目前專案處於架構設計與規格產出階段（Planning），待完成 `docs/PRD.md` 與 GitHub Issues 拆解後展開實作。

```text
# 1. 複製本機設定範本並填入 Gemini API Key（嚴禁 Commit 真實金鑰）
cp apps/005-Vriting/.env.example apps/005-Vriting/.env
cp apps/005-Vriting/apple/Secrets.xcconfig.example apps/005-Vriting/apple/Secrets.xcconfig
```
