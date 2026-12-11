# DashCues (004) — Product Requirement Document (PRD)

## Vision

DashCues 是常駐在 macOS 選單列的參考內容助手：把每個 App 的快捷鍵與常用指令、Prompt、說明整理成結構化的 Sheet，讓使用者在任何工作情境下，用最少的按鍵找到想要的內容、複製走，或把它釘在畫面上繼續參照。目標使用者是大量使用鍵盤、同時操作多個 App 的重度使用者。

## Problem Statement

- 快捷鍵、指令與提示詞散落在官方文件、文章與個人筆記，切換查找成本高。
- 操作中需要持續參照，但說明視窗容易被蓋住。
- 臨時筆記難搜尋、難分類、難備份。
- 全域喚出後要先選 App、再切 Sheet、再捲動才找得到內容，打斷工作節奏。

## Solution

每個 App 擁有多個 Sheet（快捷鍵或 Key-Value）。編輯器用於整理與編輯；面板用於「查找與取用」：以搜尋框為中心，用篩選 chip 逐層縮小範圍（App → Sheet → 關鍵字），用斜線指令切換檢視與釘選，所有操作都能只靠鍵盤完成。任何篩選結果都能釘成浮動視窗，內容隨資料即時更新。

## User Stories

### Phase 1: App Sheets 與 Key-Value（已完成，原規格 Issue #7）

#### App 與 Sheet 管理
1. [x] As a 使用者, I want 每個 App 擁有多個快捷鍵或 Key-Value Sheet, so that 我能依主題整理資料。
2. [x] As a 使用者, I want 建立 Sheet 時指定名稱與類型，且同一 App 內名稱唯一（忽略大小寫與首尾空白）, so that 內容容易區分。
3. [x] As a 使用者, I want 在編輯 App 頁面重新命名、拖曳排序、刪除 Sheet（刪除前確認）, so that 管理集中在一處。
4. [x] As a 使用者, I want 內建 App 與一般 App 擁有相同編輯與刪除權限, so that 我能完全掌控自己的資料。
5. [x] As a 使用者, I want 在 App 清單直接釘選或取消釘選 App, so that 常用 App 排在前面。

#### 遷移與資料保護
1. [x] As a 既有使用者, I want 舊資料與舊備份自動遷移為 Sheet 且不遺失, so that 升級不會損失內容。
2. [x] As a 使用者, I want 手動匯出與還原 JSON 備份（還原前確認覆寫）, so that 資料可以保存與搬移。
3. [x] As a 使用者, I want 用貼上 JSON 的方式匯入快捷鍵並預覽、編輯後再寫入指定 Sheet, so that 能用 AI 協助整理大量快捷鍵。

#### Tab Bar 與視窗同步
1. [x] As a 使用者, I want Sheet tab 列在寬度不足時收進 overflow 選單，且選中的 Sheet 始終可見, so that 版面穩定。
2. [x] As a 使用者, I want 導覽模式下按數字鍵 1–9 直達對應 Sheet, so that 切換更快。
3. [x] As a 使用者, I want 編輯器與其他視窗記住並同步各 App 目前的 Sheet, so that 行為一致。

#### Key-Value 表格
1. [x] As a 使用者, I want Key-Value 以可調欄寬與欄序的雙欄表格顯示，並記住每個 Sheet 的設定, so that 表格符合我的閱讀習慣。
2. [x] As a 使用者, I want 收合的欄位單行顯示、點擊展開、雙擊編輯、Enter 儲存、Esc 取消, so that 瀏覽與編輯各自順手。
3. [x] As a 使用者, I want 每欄有獨立複製按鈕並保留原始換行, so that 能精準取用內容。
4. [x] As a 使用者, I want 重複 Key 顯示警告但仍可儲存, so that 我不被不必要地擋住。

#### 搜尋與鍵盤操作
1. [x] As a 鍵盤使用者, I want 用方向鍵在 tab、搜尋框、表格 Key/Value 欄位間移動，⌘C 複製選中欄位, so that 不用滑鼠。
2. [x] As a 使用者, I want 搜尋結果依來源 Sheet 分組，按 Enter 或跳轉圖示回到來源並高亮該項目, so that 找到後能立刻定位。
3. [x] As a 使用者, I want 每個 App 共用最近 20 筆搜尋紀錄, so that 重複查詢更快。

### Phase 2: UI 修正、新增項目與標籤（已完成，Spec #101）

#### 穩定性與版面
1. [x] As a 使用者, I want 檔案選擇器可靠地開啟（以 Sheet 形式附著在視窗上）, so that 匯入與備份不會失靈。
2. [x] As a 使用者, I want tab 列左側完整顯示 App 名稱一行、其後才是各 Sheet tab, so that 名稱不被截斷。
3. [x] As a 使用者, I want Key-Value 收合時單行預覽，點選 key 欄時水平捲動到完整顯示, so that 長內容仍能讀完整。
4. [x] As a 使用者, I want 用方向鍵切換欄位時畫面同樣自動捲到完整顯示, so that 鍵盤與滑鼠體驗一致。

#### 新增項目
1. [x] As a 使用者, I want ⌘N 與【新增】按鈕在目前選取列下方插入新項目（未選取則加在最後）, so that 新增位置符合脈絡。
2. [x] As a 使用者, I want 切換 Sheet 後 ⌘N 仍然有效, so that 新增不會莫名失效。
3. [x] As a 使用者, I want 【新增】按鈕與搜尋框放在同一排, so that 版面更精簡。
4. [x] As a 使用者, I want 編輯器支援 ⌘W 關閉視窗, so that 與一般 macOS 視窗的操作習慣一致。

#### 標籤與排序
1. [x] As a 使用者, I want 為項目加上多個標籤，標籤在同一 App 的快捷鍵與 Key-Value 間共用, so that 分類一致。
2. [x] As a 使用者, I want 在標籤選單中直接輸入新標籤, so that 不必另外進入管理畫面。
3. [x] As a 使用者, I want 每個 Sheet 可切換顯示標籤欄（預設隱藏，顯示時才能編輯）, so that 需要時才占用空間。
4. [x] As a 使用者, I want 每個 Sheet 以「無／標籤」排序，標籤排序依第一個標籤分組並以框線呈現、未分類在最後, so that 能依主題瀏覽。
5. [x] As a 使用者, I want 搜尋同時比對標籤，結果顯示標籤欄並高亮命中的標籤與文字, so that 看得出為什麼被找到。

### Phase 3: 搜尋框優先的面板（已完成，Spec #201）

#### 開啟與版面
1. [x] As a 使用者, I want 點圖示與按全域快捷鍵都開啟同一個大面板（約螢幕可視範圍的 70%×70%）, so that 一次看到更多內容。
2. [x] As a 使用者, I want 每次開啟都是空白搜尋框且游標在搜尋框內, so that 不被上次殘留的狀態干擾。
3. [x] As a 使用者, I want 面板水平置中於選單列圖示所在的螢幕（垂直仍緊貼選單列下方）, so that 不論圖示在哪裡，面板都在視線正中。
4. [x] As a 使用者, I want 面板失去焦點時自動關閉，但自己的提示或 sheet 彈出時不被誤關, so that 行為可預期。

#### 篩選 chip
1. [x] As a 使用者, I want 空白時直接看到 App 清單（釘選優先），輸入文字即時篩選, so that 能快速找到 App。
2. [x] As a 使用者, I want ↓ 進入列表、Enter 選取 App 與 Sheet 並成為 `[App]`、`[Sheet]` chip, so that 全程不離開鍵盤。
3. [x] As a 使用者, I want 在 Sheet tab 上按 ↓ 直接進入下方項目而不加 `[Sheet]` chip（Enter 在 tab 上才加）, so that 瀏覽與確定範圍分開。
4. [x] As a 使用者, I want 輸入文字時即時顯示搜尋結果（含 App 名稱命中），清空後回到 App 清單, so that 不必先確定內容才能看到結果。
5. [x] As a 使用者, I want 在搜尋框按 Enter 把輸入確定成 `["關鍵字"]` chip，在前面 chip 限制的範圍內逐層縮小, so that 搜尋由大到小。
6. [x] As a 使用者, I want Esc 由項目退回 Sheet tab、再退回搜尋框，搜尋框內 Esc 先清未確定文字，在初始畫面再按 Esc 才關閉面板, so that 逐層退回不會誤關面板。
7. [x] As a 使用者, I want 連續快速按兩次 Esc 從任何地方回到初始畫面（App 清單、空白搜尋框、清空 chip）, so that 能一次重來。
8. [x] As a 使用者, I want Backspace 逐字刪除後再刪最內層 chip, so that 能一路退回空白。
9. [x] As a 使用者, I want ⌘F 把游標移到搜尋框, so that 與編輯器的搜尋快捷鍵一致。
10. [x] As a 使用者, I want 不加任何 chip 直接輸入關鍵字做全域搜尋，結果依 App → Sheet → 項目分層並高亮命中文字, so that 不知道內容在哪也找得到。
6. [x] As a 使用者, I want 搜尋比對 App 與 Sheet 名稱、Key、Value、標籤、快捷鍵名稱與按鍵, so that 想得到的線索都能用。

#### 取用與跳轉
1. [x] As a 使用者, I want 內容列表中 ⌘C 複製焦點欄位、Enter 展開預覽、滑鼠點選亦可, so that 兩種操作都能取用內容。
2. [ ] As a 使用者, I want 鍵盤聚焦到內容被截斷的項目時自動展開、離開時收起, so that 不必手動展開就能讀完整。
3. [x] As a 使用者, I want ⌘Enter 或跳轉按鈕開啟編輯器並定位到該 App、Sheet 與項目, so that 需要編輯時一步到位。

#### 自適應排版
1. [x] As a 使用者, I want 快捷鍵 Sheet 依寬度自動分多欄，上下鍵同欄移動、左右鍵跳到相鄰欄同一列, so that 一眼看更多。
2. [x] As a 使用者, I want Key-Value 夠寬時並排 Key 與 Value、不夠寬時只列 Key 並用 Enter 展開 Value, so that 內容完整或快速瀏覽擇一。

#### 斜線指令
1. [x] As a 使用者, I want 在空白輸入時打 `/`（已有 chip 也可以）列出指令並可篩選, so that 不必記指令名稱。
2. [x] As a 使用者, I want `/window` 打開編輯器並跳到目前的 App 與 Sheet（不帶關鍵字）, so that 需要完整功能時一個指令就到。
3. [x] As a 使用者, I want `/apps` 用較大的多欄網格顯示 App，選取後保留既有 chip, so that App 很多時更快找到。
4. [x] As a 使用者, I want `/sort` 設定按標籤排序與順向／反向, so that 面板內也能依主題瀏覽。
5. [x] As a 使用者, I want `/view` 設定只看 Key、欄數、標籤欄、命中高亮與文字大小, so that 依螢幕與習慣調整顯示。
6. [x] As a 使用者, I want `/sort` 與 `/view` 是面板自己的全域設定、關閉後仍保留、且不改動各 Sheet 儲存的設定, so that 編輯器的資料與排序不被動到。
7. [x] As a 使用者, I want `/settings` 用 ↑↓ 選擇、Enter 套用面板主題（跟隨系統／淺色／深色），Esc 只關閉浮層, so that 不碰滑鼠就能換主題。
8. [x] As a 使用者, I want 主題設定預設跟隨系統外觀、關閉後仍保留，且舊版已儲存的面板設定仍可讀取, so that 升級後不用重設。

#### 面板外觀
1. [x] As a 使用者, I want 面板、App 列表、斜線指令浮層、設定浮層與釘選視窗都套用同一組深色／淺色主題色彩, so that 外觀一致。
2. [x] As a 使用者, I want 關鍵字結果以 App 框 > Sheet 框 > Key｜Value 列呈現，命中文字高亮, so that 層級一眼看懂。
3. [x] As a 使用者, I want App 有 Logo 時標題顯示 Logo、沒有時才顯示綠色 `APP` 標籤；Sheet 標題顯示類型圖示與標籤（快捷鍵／Key-Value）, so that 快速辨識來源與類型。
4. [ ] As a 使用者, I want 快捷鍵的每個按鍵畫成鍵帽、Key-Value 的值維持等寬字, so that 內容易讀。（僅以截圖目視確認，無自動化測試）

#### 欄寬與欄標題（Spec #232）
1. [x] As a 使用者, I want 拖曳 Key｜Value 與 Value｜標籤欄線調整欄寬，並有上下限（Key 15–60%、標籤 8–30%、Value 至少 20%）, so that 依內容長短調整版面。
2. [x] As a 使用者, I want 每個 Sheet 各自記住欄寬、關閉面板後仍保留，且不寫回 Sheet、不影響編輯器欄寬、舊的面板設定仍可讀取, so that 不同 Sheet 互不影響。
3. [x] As a 使用者, I want 雙擊欄線把該 Sheet 的欄寬恢復預設（Key 34%、標籤 14%）, so that 調亂了能一步還原。
4. [x] As a 使用者, I want KEY｜VALUE｜標籤欄標題列固定在內容上方（只看 Key 時只顯示 KEY、標籤欄未開時不顯示標籤），釘選視窗的單一 Key-Value Sheet 也一樣, so that 捲動時仍知道每欄是什麼。
5. [ ] As a 使用者, I want 欄線平常低調、滑鼠移上或拖曳時以強調色高亮並顯示百分比、拖曳手感順暢、標題列捲動時固定, so that 調整時有明確回饋。（僅以截圖目視確認，滑鼠拖曳與 hover 無自動化測試）

#### 釘選視窗
1. [x] As a 使用者, I want `/pin` 或 ⌘P 把目前的篩選釘成浮動視窗，Key-Value 與快捷鍵都適用, so that 常用內容常駐畫面。
2. [x] As a 使用者, I want 釘選視窗記住篩選條件、資料變動時即時重新篩選、標題顯示篩選、內容唯讀可 ⌘C, so that 內容永遠是最新的。
3. [x] As a 使用者, I want 沒有任何 chip 時無法釘選並看到提示, so that 不會釘出過大或無意義的視窗。
4. [x] As a 使用者, I want 釘選視窗套用與面板相同的排序與檢視設定, so that 呈現一致。

## Implementation Decisions

- **Sheet 模型：** Sheet 屬於 App，有穩定識別、名稱、類型與手動排序；快捷鍵與 Key-Value 各自保留對應的資料格式。標籤庫以 App 為單位，兩種 Sheet 共用。
- **編輯器與面板分工：** 編輯器負責整理與編輯；面板只負責查找、取用與釘選，不在面板內編輯資料。
- **面板狀態模型：** 篩選狀態（chip 列表、未確定文字、焦點區域）是與畫面無關的純值型別。Enter 的意義依焦點位置決定：搜尋框內確定關鍵字，列表內選取該項目。
- **面板主題：** `/settings` 設定的主題（system／light／dark）存在同一份面板設定；顏色集中成一個主題 token 型別，由有效外觀解析後注入各畫面。
- **面板設定：** `/sort`、`/view` 是面板自己持久化的全域偏好，不寫回各 Sheet 儲存的排序與欄位設定。
- **釘選視窗：** 保存篩選條件而非快照，從資料即時重新篩選；以篩選條件作為視窗識別，相同條件只開一個。
- **排版決策：** 欄數與是否顯示 Value 欄由純函式依寬度、Sheet 類型與檢視設定決定。
- **編輯器銜接：** 指令與跳轉透過共用的導覽狀態請求編輯器切換到指定 App、Sheet，必要時定位到項目。

## Testing Decisions

- 測試只驗證外部行為：給定篩選狀態與事件序列，檢查 chip、結果樹、指令效果與排版決策。
- 純邏輯（篩選狀態、結果產生、排版決策、指令解析、面板設定、釘選篩選）以單元測試涵蓋；鍵盤與視窗流程以 hosted 視窗測試涵蓋。
- 沿用既有的 self-test 與 hosted 測試作為範本。視覺樣式由人工實機確認。
- 資料測試通過不視為 UI 操作已驗證；XCUITest 需另行在實機執行。

## Out of Scope

- 在面板內編輯、新增、刪除項目。
- 將 `/sort`、`/view` 設定同步回各 Sheet 的儲存設定。
- 釘選視窗跨重新啟動保存。
- 面板的 XCUITest（尚未補）。

## Further Notes

- 領域用語見 `GLOSSARY.md`；架構決策見 `docs/adr/`。
- Phase 3 的視覺樣式（chip、高亮、浮層、釘選視窗 tab 列）與真正的編輯器跳轉尚待實機確認。
- 已知後續項目：面板的 XCUITest、`TableKeyboardNavigation.isPinnedWindow` 殘留、`MenuPanelModel` 職責偏多。
