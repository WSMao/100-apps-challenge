# 004-DashCues

> A native macOS menu bar companion that lets you summon, browse, and pin app shortcut maps in seconds.

[![Status](https://img.shields.io/badge/Status-In%20Progress-ffb020.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS%2013%2B-111827.svg)]()
[![Stack](https://img.shields.io/badge/Stack-SwiftUI%20%2B%20AppKit-0ea5e9.svg)]()

---

## 核心痛點與價值 (Why DashCues?)

1. **快捷鍵資訊分散**：不同 App 的官方文件、教學文章與個人筆記分散，切換查找成本高。  
   **DashCues 解法**：集中成單一入口，從 menu bar 即可快速查閱。
2. **操作中難以持續參照**：一般說明視窗容易被覆蓋，邊操作邊查看不順。  
   **DashCues 解法**：可將任何篩選結果 pin 成浮動視窗，跨視窗持續顯示並即時更新。
3. **自訂快捷鍵缺乏結構化管理**：臨時筆記難搜尋、難維護，也不易備份。  
   **DashCues 解法**：提供 App 與快捷鍵的結構化管理、搜尋、排序與手動備份/還原。
4. **全域喚出不夠直覺**：進入查詢流程步驟太多，打斷工作節奏。  
   **DashCues 解法**：支援全域快捷鍵快速開啟，保持高頻使用效率。

---

## 使用者指南 (User Guide)

### 1) 快速喚出

- 點擊 menu bar 鍵盤圖示，或按你設定的全域快捷鍵，開啟面板（約為螢幕的 70%×70%，水平置中於選單列圖示所在的螢幕、緊貼選單列下方）。
- 面板每次都從空白搜尋框開始，游標已在搜尋框內，可以直接輸入。

### 2) 在面板中查找（搜尋框優先）

- 空白時下方列出 App（釘選的在前）；輸入文字即時篩選，按 **↓** 移到列表、**Enter** 選取。
- 搜尋框內以篩選 chip 逐層縮小範圍：`[App] → [Sheet] → ["關鍵字"]`。輸入時就會即時顯示結果；按 Enter 把輸入確定成關鍵字 chip；沒有未確定文字時 **Backspace** 刪最內層 chip。
- **⌘F** 把游標移到搜尋框；在 Sheet tab 上按 **↓** 直接進入內容。**Esc** 由項目退回 tab、再退回搜尋框；連續快速兩次 Esc 回到初始畫面，在初始畫面再按 Esc 關閉面板。
- 不加任何 chip 直接輸入關鍵字就是全域搜尋，結果依 App → Sheet → 項目分層，命中的文字與標籤會高亮。
- 內容區依寬度自適應：快捷鍵分多欄；Key-Value 夠寬時 Key、Value 並排，不夠寬只列 Key。**⌘C** 複製焦點欄位，**Enter** 展開預覽，**⌘Enter** 跳到編輯器該項目。
- Key-Value 內容上方有固定的 KEY｜VALUE｜標籤欄標題列：拖曳欄線調整欄寬（每個 Sheet 各自記住，只存在面板偏好、不影響編輯器），雙擊欄線恢復預設。
- 在空白輸入時打 `/` 使用指令：`/window` 開編輯器、`/apps` 大格瀏覽 App、`/sort` 與 `/view` 調整排序與檢視（面板自己的設定）、`/settings` 選擇面板主題（跟隨系統／淺色／深色，↑↓ 選擇、Enter 套用、Esc 關閉浮層）、`/pin`（或 ⌘P）把目前篩選釘成浮動視窗。
- 釘選視窗記住篩選條件並隨資料即時更新，內容唯讀，可同時釘多個；關閉視窗即取消釘選。

### 3) 管理 App 與快捷鍵

- 在面板輸入 `/window`，或雙擊 menu bar 圖示，進入編輯器。
- 在「快捷鍵」與「Key-Value」頁籤間切換；Key-Value 清單可按 App 分別建立與管理多組 Key／Value 參考內容。
- 可新增/編輯/刪除 App 與快捷鍵，並釘選常用 App。
- 支援關鍵字、標籤與按鍵組合搜尋，方便快速定位。

### 4) 備份與還原

- 在設定中可手動匯出 JSON 備份檔。
- 還原前會顯示覆寫確認，避免誤覆蓋現有資料。
- 備份可儲存到本機或 iCloud Drive（手動備份流程，非即時同步）。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)

- **UI**: SwiftUI
- **System Integration**: AppKit (`NSPanel`, 檔案面板) + Carbon (global hotkey)
- **Build**: Swift Package Manager
- **Storage**: Local JSON (`~/Library/Application Support/DashCues/shortcuts.json`)
  - Key-Value 的項目（Item）在程式裡叫 `items`，但存檔與備份的 JSON 鍵仍是 `entries`，這樣舊資料與舊備份不需遷移即可讀取；`StoredItemsKeyTests` 鎖住這個鍵。
- **Validation**: Standard SwiftPM XCTest (`swift test`) + macOS XCUITest (`./Scripts/run-ui-tests.sh test`)

### 架構概要 (Architecture Overview)

```text
Layer 5: App Entry & Window Flow
  - AppDelegate, Status Bar, Editor Window
    ▲
Layer 4: UI Views
  - MenuPanelView (Panel), EditorView (Editor), ShortcutListView
    ▲
Layer 3: UI Models & Interaction
  - ShortcutListModel, search/filter/sort interactions
    ▲
Layer 2: Services
  - ShortcutStore, GlobalHotKeyManager, PinnedFilterWindowManager
    ▲
Layer 1: Data Models & Catalog
  - ShortcutModels, ShortcutCatalog
```

### 本機開發與建置 (Getting Started)

```bash
cd apps/004-DashCues

# 1. 可選：從向量 SVG 重新生成 macOS 圖示 (.icns)
./Scripts/build-icon.sh

# 2. 開發建置
swift build

# 3. 單元與整合測試（驗證資料持久化、CRUD 規則、編輯會話、搜尋與備份還原）
swift test

# 4. 原生 UI 自動化測試（XCUITest，模擬真實滑鼠鍵盤操作）
./Scripts/run-ui-tests.sh test

# 5. 打包 Release .app Bundle 並啟動
./Scripts/build-app.sh
open build/DashCues.app
```

快速重啟：

```bash
./restart          # 快速關閉舊行程並重新打開
./restart --build  # 重新打包 Release .app 後再啟動
```

### 自動化與測試腳本說明 (Scripts Reference)

| 腳本路徑 | 用途分類 | 說明與常見使用範例 |
| :--- | :--- | :--- |
| **`Scripts/run-ui-tests.sh`** | **UI 測試驅動** | 封裝 XCUITest 測試管線。自動導向完整的 `Xcode.app` 工具鏈（設定 `DEVELOPER_DIR`）以執行 `xcodebuild test`。支援直接傳遞參數：<br>• 全套測試：`./Scripts/run-ui-tests.sh test`<br>• 單一案例：`./Scripts/run-ui-tests.sh test -only-testing:DashCuesUITests/KeyValueCheatsheetUITests` |
| **`Scripts/build-app.sh`** | **發布打包** | 編譯 Release 版本（`swift build -c release`），自動組裝標準 macOS Bundle 目錄結構（`build/DashCues.app`），注入 `Info.plist` 與 `AppIcon.icns`，並進行 Ad-hoc 本機代碼簽署（`codesign`）。 |
| **`Scripts/build-icon.sh`** | **素材生成** | 從 SVG 向量圖稿（`Assets/Logos/logo.svg`）使用 `sips` 與 `iconutil` 自動輸出 16x16 至 1024x1024 各尺寸圖檔，並封裝成標準的 `Assets/AppIcon.icns`。 |
| **`restart`** | **開發輔助** | 開發期間快速重啟 App。支援 `./restart`，或搭配 `./restart --build` 先執行 `build-app.sh` 重新編譯打包後再喚起最新版本。 |

### 文件

- 產品規格：[`docs/PRD.md`](docs/PRD.md)
- 領域用語：[`GLOSSARY.md`](GLOSSARY.md)
- 架構決策：[`docs/adr/`](docs/adr/)

`.env.example` 僅作為專案標準占位，目前無需外部 API 金鑰或環境變數。

---

## 品牌與素材 (Brand Assets)

- 主 Logo: `Assets/Logos/logo.svg`
- App Icon: `Assets/AppIcon.icns`
- Logo 候選稿: `Assets/Logos/Candidate1.svg` ~ `Assets/Logos/Candidate7.svg`

---

## 目前產品邊界 (Current Scope)

- 以 **本機資料管理 + 手動備份/還原** 為主。
