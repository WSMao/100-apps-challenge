# Invox (007) — Product Requirement Document (PRD)

## Vision

打造一款**零雲端伺服器成本、隱私優先、跨平台**的台灣發票掃描與即時建表工具。讓中小企業行政、會計與個人報帳人員能用 Apple Notes 等級的順暢掃描體驗，搭配免費系統本機 QR／OCR 辨識與自定義欄位範本，將紙本發票秒速轉換為結構化的 Google Sheets 表格與可歸檔的合併 PDF 電子檔。

---

## Problem Statement

台灣中小企業與日常報帳流程中，大量人員仍被迫逐張手打紙本發票進 Excel 或試算表，同時還要另外掃描或拍照留存電子備份。現有工具普遍存在三個斷層：
1. **缺乏自定義擷取欄位**：市面發票 App 雖能掃描，但無法依各公司報帳表格的欄位需求自由挑選、排序或擴充欄位並即時寫入指定試算表。
2. **雲端與 AI 成本門檻**：依賴雲端伺服器或付費 OCR／AI API 的方案存在長期月費、網路延遲與公司財務資料外流疑慮。
3. **手機掃描與電腦作業割裂**：手機拍照方便但大螢幕鍵盤修字較慢；既有流程往往得先傳圖再人工對照重打，效率低落。

---

## Solution

**Invox** 以 Flutter 單一程式碼庫實作（Phase 1 涵蓋 iOS 與 macOS；Windows 待實機測試通過後再做），全程不建置自有雲端資料庫，提供兩種互補的作業模式：
- **手機獨立模式（Standalone Mobile Mode）**：iOS 端獨立完成原生梯形校正掃描、免費本機 QR Code／OCR 關鍵字提取、確認視窗即時修補、寫入 Google Sheets（支援離線待同步佇列）與匯出整批合併 PDF。
- **雙端協作模式（Companion Mode）**：在同一個區域網路下，透過 macOS 端顯示的一次性配對碼（Pairing QR）連線；iOS 端專責高速連續掃描、梯形校正與本機辨識並瞬間傳送影像與文字資料至電腦，由 macOS 端獨佔待確認佇列、確認視窗編輯、Google Sheets 寫入與合併 PDF 匯出。

---

## User Stories

### Phase 1: MVP（iOS + macOS）

> 功能程式已併入 `main`，尚未完成實機驗收，因此下列項目暫不勾選。

#### 欄位範本與設定（Field Schema & Preferences）
1. [ ] 作為使用者，我希望在設定頁面從內建的 11 個台灣發票標準欄位池（日期、發票號碼、賣方統編、買方統編、賣方名稱、未稅金額、稅額、總計金額、發票類型、品項摘要、備註）中勾選與拖曳排序，以便輸出完全符合我公司表格需求的欄位範本（Field Schema）。
2. [ ] 作為使用者，我希望在預設狀態下即開啟常用欄位（日期、發票號碼、賣方統編、未稅金額、稅額、總計金額、備註），以便初次使用時無需繁複設定就能立刻開始掃描。
3. [ ] 作為使用者，我希望在欄位範本中自由新增自訂手填或固定預設值欄位（例如「費用類別」、「專案代號」），以便一併記錄發票上未印製的公司內部管理資訊。
4. [ ] 作為使用者，我希望能在設定頁開關「未印未稅／稅額時是否以 5% 自動反推」（預設關閉、留空），以便在免稅與應稅發票之間避免誤算。
5. [ ] 作為使用者，我希望能在設定頁開關「匯出合併 PDF 時是否於頁眉印出辨識摘要行」，以便自由選擇純發票影像存檔或可 `Ctrl+F` 搜尋的摘要歸檔。

#### 掃描、梯形校正與免費本機辨識（Capture & On-Device Recognition）
1. [ ] 作為 iOS 使用者，我希望開啟 App 時若尚未登入 Google 帳號則先顯示極簡白登入畫面；登入後預設進入「作業」分頁（底部為 `作業`、`設定` 兩個分頁），右上角提供常駐的【配對 icon】（未配對點擊掃碼配對，已配對高亮顯示且點擊彈出取消配對確認），畫面中央提供預設帶入當天日期的批次名稱輸入框與【開始作業】按鈕。
2. [ ] 作為 iOS 使用者，我希望點擊【掃描發票】後透過系統原生文件掃描器（`VNDocumentCameraViewController`，Apple Notes 同款）先完成自動尋邊、去陰影與高畫質梯形校正，再對該靜態校正圖執行免費本機辨識（優先解析台灣電子發票雙 QR Code，無 QR 則自動走高精度 OCR 關鍵字提取），右上角顯示【QR Code】／【OCR】切換膠囊（手動切至 QR Code 但無法辨識時，於畫面中央顯示紅色「無法辨識 QR Code」提示）。
3. [ ] 作為 iOS 使用者，我希望辨識結果直接以半透明綠色精準疊加在靜態校正後的發票原圖上（QR Code 以浮層卡片顯示、OCR 1:1 像素級對齊疊畫在原始發票文字位置），並在發票右上方提供【眼睛 icon】按鈕隨時切換隱藏／顯示辨識結果，以便快速比對原始發票。
4. [ ] 作為使用者，我希望辨識出的日期自動標準化為西元 `YYYY-MM-DD` 格式，以便寫入 Google Sheets 後可直接進行日期排序與篩選。

#### 確認視窗、重複防呆與事後修正（Review Dialog & Editing）
1. [ ] 作為手機獨立模式使用者，我希望即時辨識畫面自動記錄當前數據並於底部提供【確認】與【修正】按鈕；點擊【修正】彈出兩欄精簡排版表單（順序：`賣方名稱` → `日期｜類別` → `發票號碼｜賣方統編` → `總計金額` → `未稅金額｜稅額` → `備註`），日期欄位支援滾動式年／月／日選取器，最下方提供【儲存】按鈕。
2. [ ] 作為手機獨立模式使用者，我希望作業中畫面左上角顯示可點擊即時修改的批次名稱、右上角常駐【配對 icon】、【Google Sheets icon】（檢視試算表）與【分享 icon】（開啟系統選單選擇儲存位置或分享至其他裝置），底部提供【結束作業】與【掃描發票】按鈕。
3. [ ] 作為使用者，我希望當新掃描的發票號碼已存在於目前作業批次（Batch）時，確認視窗跳出醒目警告並防止手滑連點（但仍保留「仍要寫入」選項），以便避免重複報帳。
4. [ ] 作為使用者，我希望能在作業批次清單中重新點開已確認的發票單據（Invoice Document）修改內容，並自動更新（Update）Google Sheets 中對應的那一列（row），以便事後發現打錯字時不必手動去試算表翻找修正。

#### Google Sheets 即時寫入與離線佇列（Google Sheets Sync）
1. [ ] 作為使用者，我希望能直接透過「使用 Google 登入」（僅授權非敏感的 `drive.file` 權限）連結我的 Google 帳號，無需設定任何 API Key 或開發者後台。
2. [ ] 作為使用者，我希望登入後可選擇「一鍵新建 Invox 試算表」或「挑選既有試算表與指定工作表（Tab）」，以便把發票寫入我指定的表格。
3. [ ] 作為使用者，我希望目標工作表為空時自動寫入第 1 列標題列；日後即使我調整欄位範本順序或新增欄位，寫入時仍依據第 1 列標題名稱對齊對應的欄（column）（新欄位自動補在最右側），以便新舊資料永不錯欄。
4. [ ] 作為手機獨立模式使用者，我希望在外出無網路或網路瞬斷導致寫入失敗時，按下確認後單據能安全存入本機並標記為「待同步（Pending Sync）」且不中斷繼續掃描，待網路恢復後自動或一鍵補寫入 Google Sheets。

#### 雙端協作模式（Companion Mode — iOS + macOS LAN）
1. [ ] 作為 macOS 端使用者，我希望畫面顯示配對碼（Pairing QR，含區網位址與 6 位數 Token），讓 iOS 手機一掃即完成區網配對，之後自動重連上次配對，免手動輸入 IP。
2. [ ] 作為雙端協作模式使用者，我希望配對成功後 iOS 端自動切換為精簡掃描器（頂部顯示「已配對」與中斷鈕、底部顯示【傳送】鈕、右上角提供 toggle 切換展開／收合的已傳送紀錄清單與縮圖預覽，不跳手機確認表單且手機不需登入 Google），以便我單手高速連續掃描整疊發票。
3. [ ] 作為 macOS 端使用者，我希望手機連續傳進來的發票單據自動排入「待確認佇列（Review Queue）」，不打斷我正在編輯的那一張；當我以鍵盤（`Enter` 確認寫入並秒切下一張、`←` / `→` 檢視上下筆紀錄）核對並確認後，由電腦端寫入 Google Sheets。

#### BYOK AI 補辨識（Bring Your Own Key AI Fallback）
1. [ ] 作為使用者，我希望在設定頁填入自備的 AI API Key（支援 Google Gemini 與 OpenAI，僅存於本機系統鑰匙串；顯示完整金鑰前需驗證身分），當 QR／OCR 辨識不足時，可選擇以 OCR 文字、發票圖片或「先文字後圖片」呼叫 AI 補辨識。

#### 作業批次與合併 PDF 電子存檔（Batch & PDF Archival）
1. [ ] 作為使用者，我希望每次作業歸屬於一個可自訂名稱的作業批次（預設為當天日期，如 `2026-12-19 報帳批次`），以便分批管理發票影像與紀錄。
2. [ ] 作為使用者，我希望整批發票核對完成後，一鍵匯出單一合併 PDF（統一 A4 直式、每頁 1 張發票置中等比縮放、每頁壓縮至約 150–300 KB，並依設定開關決定是否於頁眉印出辨識摘要行）。
3. [ ] 作為使用者，我希望結束作業或匯出合併 PDF 後該批次保存下來，可在【批次管理】中重新開啟繼續作業、改名、排序篩選、多選合併匯出單一 PDF、查看各批次連結的試算表，或手動清理空間。

---

### Phase 2: Expansion（Planned）

#### 掃描機器＋電腦批次辨識（Mode 3: Desktop Batch PDF Import）
1. [ ] 作為電腦端使用者，我希望直接匯入印表機掃描的多頁 PDF 或圖片集並自動拆頁，由電腦本機免費 OCR（Windows WinRT OCR／macOS Vision）搭配關鍵字規則批次辨識，並優先標示低信心度頁面供快速核對與匯出。

#### 全跨平台擴充（Windows & Android）
1. [ ] 作為 Android 使用者，我希望使用與 iOS 相同的手機獨立模式與雙端協作模式（透過 `ML Kit Document Scanner` 與 `ML Kit Text Recognition` 達成免費梯形校正與繁中 OCR）。
2. [ ] 作為 Windows 使用者，我希望在 Windows 上運行與 macOS 功能對等的桌面端（支援區網協作、待確認佇列、Google Sheets 寫入與合併 PDF 匯出）。此項在 iOS 與 macOS 實機測試通過後才開始。

#### 本機 Excel 進階支援（Optional Local `.xlsx`）
1. [ ] 作為離線辦公使用者，我希望能將批次結果直接匯出或追加至本機 `.xlsx` 檔案（並優雅處理 Windows 檔案鎖定提示）。

---

## Implementation Decisions

- **跨平台架構（ADR-0001）**：採用 Flutter 單一程式碼庫支援 iOS 與 macOS（Phase 1），Windows 於實機測試通過後再做，共享核心領域引擎、狀態管理、Google Sheets 同步與 PDF 生成邏輯；各平台僅實作薄型原生橋接層（Platform Channels）。
- **零成本辨識管線（ADR-0002、ADR-0005）**：
  - 採 iOS 原生 `VNDocumentCameraViewController`（Apple Notes 同款掃描器）先取得高畫質梯形校正靜態圖，再對該靜態圖執行單次高精度 `Vision` 管線：(1) 台灣電子發票雙 QR Code 解析（含 Big5／UTF-8 編碼與品項接續解析）、(2) `Vision` 繁中本機 OCR ＋ 關鍵字／空間啟發式規則引擎（抽取字軌 `[A-Z]{2}-?\d{8}`、具檢核碼驗證之 8 碼統編、民國／西元日期、金額與賣方名稱補齊），並將辨識結果以半透明綠色 1:1 精準疊加於靜態校正發票圖上（支援眼睛圖示開關隱藏／顯示）。
  - 所有日期標準化為 `YYYY-MM-DD`；未稅／稅額缺漏預設留空，由設定旗標控制 5% 反推行為。
  - 預留 `RecognitionProvider` 抽象介面，桌面端透過 macOS `Vision` 執行本機 OCR；BYOK AI Adapter 支援 Gemini 與 OpenAI。
- **Google Sheets 契約與離線佇列（ADR-0003）**：
  - OAuth 僅申請非敏感權限 `https://www.googleapis.com/auth/drive.file`，支援新建試算表與透過挑選器選取既有試算表及分頁。
  - 寫入契約以第 1 列標題名稱作為欄（column）對齊鍵，新增自訂欄位自動附加於最右側；寫入成功後回存該筆單據對應的工作表列識別資訊（row index / unique row ID），以支援批次內事後修改同步更新（Update）原列。
  - 本機持久化層維護「作業批次（Batch）」與「待同步佇列（Pending Sync Queue）」，保存壓縮後影像與單據狀態，網路恢復時自動觸發冪等重試。
- **雙端協作模式單向交接協定（ADR-0004）**：
  - macOS 端啟動本機區網 HTTP + WebSocket 伺服器並產生配對碼（Pairing QR，包含 LAN IP、Port 與 6 位數 Token）；未通過 Token 驗證的連線一律拒絕。
  - 配對後 iOS 端進入單向推播模式：每完成一張掃描與本機辨識，即透過區網傳送壓縮影像（約 150–300 KB JPEG）與結構化辨識 JSON 至 macOS 端。
  - macOS 端維護 FIFO「待確認佇列（Review Queue）」，獨佔確認視窗、編輯、Google Sheets 寫入（Single Writer）與合併 PDF 匯出，徹底消除雙端編輯衝突與重複寫入風險。
- **合併 PDF 生成器**：
  - 以統一 A4 直式版面逐頁渲染批次內已確認之發票單據，影像置中等比縮放並維持清晰壓縮比例；若使用者開啟「頁眉辨識摘要」，於每頁上方嵌入內嵌繁中字型之單行摘要（如 `日期｜發票號碼｜賣方統編｜總計`），確保輸出檔案可全文檢索。

---

## Testing Decisions

遵循 `rules.md` 與 TDD 原則，所有自動化測試僅透過公開介面（Public Seams）驗證可觀察行為，Mock 僅限於外部系統邊界（Google API、系統相機／OCR 原生通道、網路連線與時間），不 Mock 內部協作者：

1. **純領域邏輯單元測試（Unit Tests — Dart / Flutter Test）**：
   - **台灣電子發票雙 QR Code 解析器**：測試標準左／右 QR、品項跨 QR 串接、Big5／UTF-8 編碼、缺漏或損壞字元之降級行為。
   - **OCR 關鍵字與規則引擎**：測試收銀機長條發票、二聯／三聯機打發票、雜訊文字、民國／西元日期轉換 `YYYY-MM-DD`、未稅／稅額留空與 5% 反推開關。
   - **欄位範本與標題對齊器**：測試欄位增減、重排、既有工作表標題比對與新欄位補最右側的列（row）組裝結果。
   - **重複發票號碼偵測**：測試同批次重複偵測、格式化差異（有無連字號 `-`）比對。
2. **狀態機與本機持久化測試（State & Local Storage Tests）**：
   - 驗證作業批次生命週期（建立、新增單據、匯出後封存、重匯、刪除清理）。
   - 驗證待同步佇列（離線寫入入列、重試成功出列、部分失敗保留、事後修改同步更新）。
   - 驗證 macOS 端待確認佇列（連拍多張依序入列、不中斷當前確認視窗、確認後自動切換下一張）。
3. **外部契約與區網協定整合測試（Contract & Protocol Tests）**：
   - 以 HTTP Stub 測試 Google Sheets Client（新建試算表、補標題列、追加列、更新指定列、401/429/Timeout 錯誤降級入待同步佇列）。
   - 以本地 Loopback WebSocket 測試配對 Token 驗證（有效 Token 放行、無效／過期 Token 拒絕）與影像＋辨識資料完整傳送。
4. **元件整合與 PDF 輸出驗證（Widget & Artifact Verification）**：
   - 驗證確認視窗空值高亮、重複發票警示條、事後修改流程與鍵盤快捷鍵行為。
   - 驗證合併 PDF 生成器輸出之頁數與批次單據數一致、開關頁眉摘要時文字層正確存在或隱藏。
   - *(自動化測試位於 `test/`；相機、配對與系統分享等原生行為仍需實機驗收。)*

---

## Out of Scope

以下項目明確排除於 **Phase 1（MVP）** 之外：
- 自架雲端伺服器或雲端資料庫（使用者資料僅存於本機與使用者自己的 Google Sheets）。
- 模式 3：掃描機器多頁 PDF 匯入與電腦端本機 OCR 批次辨識（移至 Phase 2）。
- Windows 桌面端與 Android 手機端（移至 Phase 2）。
- 本機 Excel（`.xlsx`）即時寫入與 Windows Excel COM 自動化（移至 Phase 2 視需求評估）。
- 雙端協作模式下於手機端進行確認、編輯或直接寫入 Google Sheets（依 ADR-0004 明確排除）。
- 多人帳號權限管理、團隊審核簽核流程與 ERP 系統專屬格式匯出。

---

## Further Notes

- **領域文件與架構決策**：
  - [GLOSSARY.md](../GLOSSARY.md)
  - [ADR-0001: Flutter Single Codebase](./adr/0001-flutter-single-codebase.md)
  - [ADR-0002: On-Device Free Recognition Pipeline](./adr/0002-on-device-recognition-pipeline.md)
  - [ADR-0003: Google Sheets via `drive.file` Scope](./adr/0003-google-sheets-drive-file-scope.md)
  - [ADR-0004: Companion Mode Unidirectional Handoff](./adr/0004-companion-mode-unidirectional-handoff.md)
  - [ADR-0005: Capture-First Unified Recognition Pipeline](./adr/0005-capture-first-unified-recognition.md)
- **UI 設計準則（Canonical Wireframe Reference）**：
  - 互動式高擬真設計原型已定案並保存於 [`docs/design/invox-wireframe-prototype.html`](./design/invox-wireframe-prototype.html)（極簡白商務風格，完整涵蓋 iOS 與桌面兩端畫面、欄位順序、互動狀態與快捷鍵）。
  - **強制規範**：後續透過 `/to-spec` 與 `/to-tickets` 產出之所有 UI 相關實作 Issues **必須明確引用此設計檔**，實作時需嚴格對齊設計圖之版面配置、元素精簡度與互動行為。
- **開發前置準備（開發者一次性設定）**：
  - 於 Google Cloud Console 建立免費專案、啟用 Google Sheets API 與 Google Drive API、設定 OAuth 同意畫面（`drive.file` 非敏感權限）並取得 iOS 與 Desktop OAuth Client ID（桌面端另需 Client Secret），填入 `.env`（參見 `.env.example`）。
