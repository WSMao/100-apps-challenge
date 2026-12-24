# 005-Vriting

> 一鍵口述、結構化輸出：將雜亂跳躍的思緒直接說出來，由 AI 即時整理為條理分明的文字。再也沒有說錯或說不好的負擔，想到什麼就說什麼，隨時把當下珍貴的想法紀錄下來。

[![Status](https://img.shields.io/badge/Status-Active-emerald.svg)]()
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
- **AI Pipeline**：Google Gemini Multimodal Interactions API（預設 `gemini-4-hydrogen`，直接傳送音訊進行理解與結構化輸出）
- **Local Storage**：SQLite / SwiftData（Local-First 抽象介面，預留未來對接 Supabase 跨平台同步）
- **Future Platforms**：`windows/`、`android/`（共用 `docs/` 規格與雲端資料層）

### 架構概要 (Architecture Overview)

```text
apps/005-Vriting/
├── apple/                  # Xcode Workspace (macOS MVP + 預留 iOS 擴充)
│   ├── CoreKit/            # 共用 Swift Package：錄音、Gemini API、Prompt 管理、SwiftData 儲存層
│   ├── VritingMac/         # macOS Menu Bar App、全域熱鍵監聽、Pill Overlay 與 Target Insertion
│   ├── Scripts/
│   │   └── build-app.sh    # 打包 Vriting.app（注入本機 Secrets.xcconfig 的 GEMINI_API_KEY）
│   └── Secrets.xcconfig.example
├── docs/                   # 產品規格 (PRD.md)、名詞表 (GLOSSARY.md) 與架構決策 (adr/)
├── app-manifest.json       # Challenge Showcase 資料驅動清單
├── .env.example            # 環境變數範本
└── README.md
```

### 本機開發與建置 (Getting Started)

```text
# 1. 複製本機設定範本並填入 Gemini API Key（嚴禁 Commit 真實金鑰）
cp apps/005-Vriting/.env.example apps/005-Vriting/.env
cp apps/005-Vriting/apple/Secrets.xcconfig.example apps/005-Vriting/apple/Secrets.xcconfig

# 2. 執行單元與整合測試
swift test --disable-sandbox --package-path apps/005-Vriting/apple/CoreKit
swift test --disable-sandbox --package-path apps/005-Vriting/apple/VritingMac

# 3. 建置並封裝 macOS Menu Bar App（產出 apps/005-Vriting/apple/build/Vriting.app）
bash apps/005-Vriting/apple/Scripts/build-app.sh
```

> **macOS 本機權限與 `Fn` 鍵提醒**
> - **穩定保留輔助使用（Accessibility）權限**：建議在「鑰匙圈存取 → 憑證輔助程式 → 製作憑證」建立一張名為 `Vriting Local Dev` 的自簽 Code Signing 憑證；`build-app.sh` 會自動偵測並使用該憑證簽章，避免每次重新編譯後需重新授權。若使用預設 ad-hoc 簽章重新打包，請在系統設定「輔助使用」清單先選取 `Vriting` 按 `−` 移除後再重新加入。
> - **避免系統搶走 `Fn` 鍵**：若使用預設 `Fn` 快捷鍵，請於 macOS「系統設定 → 鍵盤 → 按下 🌐 鍵以」改為「不執行任何動作（Do Nothing）」。
