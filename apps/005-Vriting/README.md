# 005-Vriting

> 一鍵口述、結構化輸出：將雜亂跳躍的思緒直接說出來，由 AI 即時整理為條理分明的文字。再也沒有說錯或說不好的負擔，想到什麼就說什麼，隨時把當下珍貴的想法紀錄下來。

[![Status](https://img.shields.io/badge/Status-Active-emerald.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20iOS%20%7C%20Windows%20%7C%20Android-blue.svg)]()
[![License](https://img.shields.io/badge/License-MIT-blue.svg)]()

---

## 核心痛點與特色 (Why Vriting?)

1. **從「逐字聽寫」進化為「結構化表達」**：傳統語音輸入只做逐字轉錄，遇到口誤、跳躍思考或中英夾雜時仍需手動大幅修改；Vriting 直接透過多模態 LLM 理解語意、自動糾錯並依指定 Prompt Preset 整理為條列式、Mail 或高品質 AI Prompt（Structured Output）。
2. **極致零打斷的雙平台輸入體驗（macOS + iOS）**：
   - **macOS (`VritingMac`)**：常駐右上角 Menu Bar，單按 `Fn` 鍵在任何應用程式中啟動/結束 Dictation Session，搭配螢幕底部無焦點 Pill Overlay，結束後自動執行 Target Insertion（無焦點則退回剪貼簿）。
   - **iOS (`VritingiOS` + `VritingKeyboard`)**：透過系統自訂鍵盤在任意 App 內切換 Active Prompt、一鍵 Deep-Link 喚起 Host App 錄音並於返回時自動將 Structured Output 寫入游標處，亦可直接於 Host App 內口述與快速插入最近歷史。
3. **可客製化的多場景 Prompt 系統**：內建預設結構化 Prompt Preset（自動帶入偏好語言），並支援自訂多組背景 Prompt，錄音期間可於 macOS Pill Overlay、iOS Dictation HUD 或鍵盤擴充功能即時切換。
4. **Local-First 與完整歷史留存**：每次 Dictation Session 結果皆自動保存為本機 History Entry（iOS 端透過 App Group 於 Host App 與鍵盤間共享）；若 API 請求失敗會保留原始音訊以供播放與一鍵重試，確保口述內容永不遺失。

---

## 使用者指南 (User Guide)

### macOS（Menu Bar App）
1. **常駐啟動**：開啟 `Vriting.app` 後，應用程式常駐於右上角 Menu Bar（不佔用 Dock 空間）。
2. **開始 / 結束 Dictation Session**：在任意輸入情境按下 `Fn` 鍵（或自訂快捷鍵）啟動聽寫，螢幕底部正中央將顯示 Pill Overlay 與即時波形；再次按下 `Fn` 鍵結束聽寫並進行 AI 整理（按 `Esc` 可取消）。
3. **Target Insertion 與歷史紀錄**：AI 整理完成後，若有文字游標焦點將自動貼入（並可選擇保留或還原原剪貼簿）；若無焦點則自動複製到剪貼簿。所有 History Entry 皆可於點擊 Menu Bar Icon 開啟的主視窗中查看、播放/重試失敗音訊與一鍵複製。

### iOS（Host App + Keyboard Extension）
1. **權限與鍵盤啟用**：首次開啟 `VritingiOS` 時依引導授予麥克風權限，並至 iOS「設定 → 一般 → 鍵盤 → 鍵盤 → 新增鍵盤」加入 **Vriting**，同時開啟「允許完整取用（Allow Full Access）」以啟用 App Group Handoff 與鍵盤跳轉錄音。
2. **Host App 內聽寫與管理**：透過底部四個分頁（`Dictate`、`History`、`Prompts`、`Settings`）直接啟動 Dictation HUD、搜尋/複製/播放與重試失敗的 History Entry、管理 Prompt Preset，並調整輸出語言、模型與剪貼簿同步選項。
3. **透過 `VritingKeyboard` 在任意 App 輸入（Stay-in-App 模式）**：
   - 於任意輸入框切換至 Vriting 鍵盤，可直接在鍵盤頂部切換 Active Prompt 或點選最近 History Entry 立即插入。
   - 由於 iOS 禁止 Keyboard Extension 直接開啟麥克風，首次點擊鍵盤按鈕（空心麥克風圖示）會透過 `vriting://` Deep-Link 開啟一次 Host App 啟動背景音訊待命（`UIBackgroundModes: audio`），或在 Host App `Dictate` 分頁預先點選 **Activate Stay-in-App Keyboard Mic**。
   - **自動喚醒與返回導引**：若先前已在多工手動滑掉關閉 Vriting，再次點擊鍵盤後超過 0.7 秒無背景回應會自動清除過期心跳並立即喚醒 Vriting；於 `#if DEBUG` 本機版啟動待命後會嘗試自動跳回原 App，若因新版 iOS 限制無法自動跳回則顯示提示引導點擊系統左上角返回鍵回到原 App（詳見 `docs/adr/0002-ios-keyboard-background-standby-and-auto-return.md`）。
   - 待命啟動後回到原本的 App，鍵盤圖示即會變成實心麥克風（`Stay in App`）：之後只需點一次開始錄音、再點一次停止並整理，不需離開當前 App 就會自動透過 `textDocumentProxy` 插入並寫入剪貼簿。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)
- **Apple Platforms (`apple/`)**：Swift + SwiftUI，單一 `Vriting.xcworkspace` 共用 `CoreKit`（包含 macOS Menu Bar App `VritingMac`、iOS Host App `VritingiOS` 與 Keyboard Extension `VritingKeyboard`）
- **iOS Cross-Process Handoff**：App Group (`group.com.wsmao.vriting`) 共享儲存與快照、Darwin Notification 即時同步與 `vriting://` URL Scheme Deep-Link
- **AI Pipeline**：Google Gemini Multimodal Interactions API（預設 `gemini-4-hydrogen`，直接傳送音訊進行理解與結構化輸出）
- **Local Storage**：SwiftData（Local-First 抽象介面，支援 App Group 共享容器並預留未來對接 Supabase 跨平台同步）
- **Future Platforms**：`windows/`、`android/`（共用 `docs/` 規格與雲端資料層）

### 架構概要 (Architecture Overview)

```text
apps/005-Vriting/
├── apple/                       # 單一 Xcode Workspace（macOS + iOS 共用 CoreKit）
│   ├── Vriting.xcworkspace/     # 整合 CoreKit、VritingMac 與 VritingiOS 專案與 Shared Schemes
│   ├── CoreKit/                 # 共用 Swift Package：錄音/AVAudioSession 中斷處理、Gemini API、Prompt 管理、SwiftData 儲存層、App Group Handoff 與 Mobile AppModel
│   ├── VritingMac/              # macOS Menu Bar App、全域熱鍵監聽、Pill Overlay 與 Target Insertion
│   ├── VritingiOS/              # iOS Xcode 專案（Xcode Project + Entitlements + xcconfig）
│   │   ├── VritingiOS/          # iOS Host App（Dictation HUD、即時波形、權限引導、History/Prompts/Settings）
│   │   ├── VritingKeyboard/     # iOS Keyboard Extension（Prompt 切換、最近歷史插入、Deep-Link 錄音與 Target Insertion）
│   │   ├── VritingiOSTests/     # iOS Host 整合測試
│   │   └── Config/              # VritingiOS.xcconfig（載入本機 Secrets.xcconfig）
│   ├── Scripts/
│   │   └── build-app.sh         # 打包 macOS Vriting.app（注入本機 Secrets.xcconfig 的 GEMINI_API_KEY）
│   └── Secrets.xcconfig.example
├── docs/                        # 產品規格 (PRD.md) 與架構決策 (adr/)
├── GLOSSARY.md                  # 領域專有名詞表
├── app-manifest.json            # Challenge Showcase 資料驅動清單
├── .env.example                 # 環境變數範本
└── README.md
```

### 本機開發與建置 (Getting Started)

```text
# 1. 複製本機設定範本並填入 Gemini API Key（嚴禁 Commit 真實金鑰）
cp apps/005-Vriting/.env.example apps/005-Vriting/.env
cp apps/005-Vriting/apple/Secrets.xcconfig.example apps/005-Vriting/apple/Secrets.xcconfig

# 2. 執行 macOS / SwiftPM 單元與整合測試（CoreKit + VritingMac）
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --disable-sandbox --package-path apps/005-Vriting/apple/CoreKit
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --disable-sandbox --package-path apps/005-Vriting/apple/VritingMac

# 3. 執行 iOS Simulator 測試（CoreKit + VritingiOS）
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild test \
  -workspace apps/005-Vriting/apple/Vriting.xcworkspace \
  -scheme CoreKit \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  CODE_SIGNING_ALLOWED=NO

DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild test \
  -workspace apps/005-Vriting/apple/Vriting.xcworkspace \
  -scheme VritingiOS \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  CODE_SIGNING_ALLOWED=NO

# 4. 建置並封裝 macOS Menu Bar App（產出 apps/005-Vriting/apple/build/Vriting.app）
bash apps/005-Vriting/apple/Scripts/build-app.sh

# 5. 於 Xcode 開啟 Workspace 執行 iOS Host App（會一併內嵌 VritingKeyboard）
open apps/005-Vriting/apple/Vriting.xcworkspace
```

> **平台權限與開發環境提醒**
> - **macOS — 穩定保留輔助使用（Accessibility）權限**：建議在「鑰匙圈存取 → 憑證輔助程式 → 製作憑證」建立一張名為 `Vriting Local Dev` 的自簽 Code Signing 憑證；`build-app.sh` 會自動偵測並使用該憑證簽章，避免每次重新編譯後需重新授權。若使用預設 ad-hoc 簽章重新打包，請在系統設定「輔助使用」清單先選取 `Vriting` 按 `−` 移除後再重新加入。
> - **macOS — 避免系統搶走 `Fn` 鍵**：若使用預設 `Fn` 快捷鍵，請於 macOS「系統設定 → 鍵盤 → 按下 🌐 鍵以」改為「不執行任何動作（Do Nothing）」。
> - **iOS — App Group 與實機簽章**：本機 Simulator 執行測試可使用 `CODE_SIGNING_ALLOWED=NO`（無 App Group provisioning 時 Host App 會自動退回本機 Application Support 儲存）；若要在實機驗證 `VritingiOS` 與 `VritingKeyboard` 跨行程 App Group (`group.com.wsmao.vriting`) 同步，請於 Xcode 為兩個 Target 指定同一組 Development Team 並啟用該 App Group。
