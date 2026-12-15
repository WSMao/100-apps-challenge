# Creative-Neuro (003) — Product Requirement Document (PRD)

## Vision

以無限白板打造整合式視覺化思考工具，讓心智圖極速發想、結構化流程圖（Mermaid + ELK 自動排版）、多媒體白板物件與自由手繪能在同一空間無縫並存並互相關聯；並於後續階段結合內建 AI 對話（文字與語音輸入）、自然語言繪圖與 MCP，成為開發者與思考者的共創白板。

---

## Problem Statement

視覺化思考工作者在整理想法與系統架構時，往往需要在「心智圖工具（快速鍵盤發想）」、「流程圖工具（自動排版與語法同步）」與「自由白板（無邊界構圖、圖片與手繪）」之間反覆切換。現有工作區設計存在以下痛點：

1. **操作流中斷**：缺乏直覺的鍵盤發想與滑鼠手勢（右鍵平移、雙擊建立、懸停拉線），或是手勢與畫布框選相互衝突。
2. **概念邊界混淆**：過去每個節點同時維護 `auto-elk` / `manual` / `fixed` 三種狀態容易與手動拖曳產生認知衝突；`Logical Group` 與 `Frame`、圖層（`Layer`）與疊放順序（`Z-Order`）、`Line Jump` 與線型分類之間邊界不夠清晰。
3. **白板編輯與排版能力不足**：缺少圖片物件匯入與縮放、物件對齊與自動參考線、完整的 Style 控制（背景色、文字色、線條色與粗度），以及獨立封裝的心智圖（`MindMap Mode`）自動均衡對稱排版。
4. **分頁與復原不可靠**：關閉 `Page` Tab 直接等同刪除且無恢復入口；JSON 專案匯入失效；拖曳或背景同步容易污染 Undo/Redo 堆疊。

---

## Solution

打造一個概念邊界清晰、操作零阻力且具備交易級 Undo/Redo 保障的無限畫布工作區：以 `Lock` 單一屬性取代繁瑣的節點佈局狀態，將 `Auto Layout`（One-shot / Continuous）收斂至 `Page` 與 `Diagram` 容器層級，並將 `MindMap Mode` 整合為 `Diagram` 內的一等公民模式，同時補齊 `Image` 物件、對齊參考線、畫布級 `Line Jump`、完整 `Style` 控制與純 `.neuro.json` 專案匯入/匯出。

---

## User Stories

### Phase 1: 核心畫布、雙向圖表與完整編輯體驗 (MVP)

#### 一、操作與互動 (Operations & Interactions)
1. [x] As a 畫布使用者, I want 在任何工具模式下用滑鼠右鍵拖移平移畫布、單擊右鍵則開啟應用專屬上下文選單並攔截瀏覽器原生選單, so that 我可以隨時快速移動視野或執行快捷操作而不被原生選單打斷。
2. [x] As a 畫布使用者, I want 使用垂直滾輪上下捲動、`⇧ + 滾輪` 左右捲動、`⌘/Ctrl + 滾輪` 或觸控板雙指縮放畫布, so that 我能流暢地進行多維度畫布導覽。
3. [x] As a 畫布使用者, I want 在空白處直接左鍵拖曳拉出矩形選取框（完整涵蓋模式 `SelectionMode.Full`，無需按住 Shift），且在快速框選時不會發生狀態乒乓循環或黑屏崩潰, so that 我能精準且穩定地框選目標物件。
4. [x] As a 畫布使用者, I want 選中物件時看到清晰的高亮外框（如亮青藍 Ring/Outline）, so that 我能一眼辨識目前的選取焦點。
5. [x] As a 畫布使用者, I want 滑鼠懸停在物件上時拖曳四周的「+」連接點拉出連線並吸附至目標物件（且四個「+」連接點平時隱藏、中心精確對齊物件中心線與邊框交點）, so that 畫布保持簡潔且能不切換工具就快速建立關聯。
6. [x] As a 畫布使用者, I want 在畫布空白處左鍵雙擊即時於滑鼠座標建立一個新的浮動物件，且其物件類型（含子類型，如形狀或圖表模式）與我最後一次新增的物件相同, so that 我能連續快速建立同類型元素而不用反覆切換工具列。
7. [x] As a 畫布使用者, I want 在一般 `Page` 畫布上選取節點後，使用 `Tab`（子節點）、`Enter`（兄弟節點）與 `⌥ + 方向鍵` 進行避障衍生並記憶最後建立方向，且支援方向鍵（`↑` / `↓` / `←` / `→`）跳轉選取鄰近物件（若超出畫面自動平移視窗確保可見）、`⌘ + 方向鍵`（1px）與 `⌘ + ⇧ + 方向鍵`（10px）微調位置，以及 `⌥ + 拖動` 複製物件（加按 `⇧` 鎖定水平／垂直方向）, so that 我能高效率在白板上進行鍵盤與滑鼠混合操作。
8. [x] As a 畫布使用者, I want 左鍵矩形框選時，只有當 `Connector` 的 Source 與 Target 兩端物件皆完整落在選取框內才將該連線選中, so that 框選局部區域時不會誤選連往框外的線段。
9. [x] As a 畫布編輯者, I want 雙擊文字或形狀物件進行行內文字編輯，並可按 `Backspace` / `Delete` 刪除選取物件及其附屬連線, so that 我能快速修正文字與清理畫布。
10. [x] As a 畫布編輯者, I want 選取節點後使用 `⌘C`（複製）、`⌘X`（確認系統剪貼簿寫入成功後才剪下，失敗則保留節點並提示；Undo 一步還原）、`⌘V`（貼上於滑鼠位置，滑鼠不在畫布上則貼在視窗中心；貼上點落在展開的 `Frame` 內時，所有貼上的物件都成為其子物件）與 `⌘D`（複製並偏移 24px 貼上；含巢狀／舊版 `Diagram` Focus 內的物件；複製與剪下顯示簡短提示，`MindMap` 的 `Summary`／`Boundary` 不會被複製並會提示），並可在右鍵選單使用 Copy / Cut / Duplicate / Paste，系統剪貼簿為多格式（`text/plain` 為人類可讀的節點文字、多個節點以換行分隔，貼到外部程式不會出現 JSON；節點資料放在帶版本標記的自訂格式，瀏覽器不支援時改放 `text/html` 的 data 屬性；讀取時優先取自訂格式並相容舊版 JSON 純文字，其餘視為外部內容，見下一則「外部貼上」）、貼上目標以滑鼠所在的可編輯 `MindMap`／`Diagram` 區域優先（`MindMap` 內沒選節點時貼成 `Floating Node`，在 `Page` 內嵌的 `MindMap`／`Diagram` 上按 `⌘V` 不再貼到 `Page`），其次內部選取，最後才是 `Page`；選中 `Shape`／`Text` 時貼上節點資料貼成新節點、不改動該節點文字、複製 `Frame` 時一併帶上後代、`Connector` 只複製兩端皆在範圍內者，且 `Page` 與 `Diagram`（`Editing` 與 `Focus`）可互貼（只貼雙方都支援的類型，其餘略過並顯示提示）、`MindMap` 可貼到 `MindMap`（複製一律含所有子孫；有選中節點則成為其子節點，否則為 `Floating Node`）並可與 `Page`／`Diagram` 互貼（MindMap → Page／Diagram 時父子關係轉為有方向的 `Connector`，保留 MindMap 排版後的相對位置，且 `Connector` 的出口邊依父節點排列方向記錄（Left to Right 由右側出、Right to Left 由左側出、Top to Bottom 由下方出、Bottom to Top 由上方出）；Page／Diagram → MindMap 貼 `Text`／`Shape`／`Image`（`Image` 保留 asset／網址，Page 與 MindMap 的 `Image` 可雙向互貼），`Connector` 僅在構成樹狀時轉為父子關係），輸入框、`CodeMirror` 與行內文字編輯中不攔截 `⌘C` / `⌘V`, so that 我能像一般編輯器一樣快速複製與重組畫布內容。
11. [x] As a 畫布編輯者, I want 在 `Page`、`Diagram`（`Editing` 與 `Focus`）與 `MindMap` 按 `⌘V` 貼上來自 App 外部的純文字（成為 `Text` 節點）或圖片（螢幕截圖、從網頁複製的圖片；成為 `Image` 節點，沿用既有圖片匯入與 IndexedDB `Asset` 儲存，等比縮小至最寬 400px 並保留原圖），貼上位置與目標與節點貼上相同（滑鼠位置、滑鼠所在的 `MindMap`／`Diagram` 優先、落在展開 `Frame` 內即成為其子物件、`MindMap` 內成為選中節點的子節點或 `Floating Node`），優先順序為 App 自己的節點資料 > 圖片 > 文字（剪貼簿同時有圖片與文字時取圖片），多行或很長的文字以最寬 320px 換行；在 `Page` 與 `Diagram`（`Editing` 與 `Focus`）恰好選中一個 `Shape`／`Text`（未鎖定、不在行內編輯）時，外部純文字會取代該節點的文字（節點數不變，一次 Undo 還原舊文字），未選中、選中兩個以上或選中其他類型時仍貼成新的 `Text` 節點，外部圖片與 App 自己的節點資料仍貼成新節點；文字編輯中不攔截；一次貼上為單一 Undo 步驟, so that 我能把截圖、網頁圖片與其他程式的文字直接丟進畫布。

#### 二、專案與 Page 管理 (Project & Page Management)
1. [x] As a 思考工作者, I want 系統開啟時自動載入內建三頁互動式展示專案（Mindmap Brainstorming、System Architecture、Mermaid Flow & Sub-Diagram），並支援點擊「Reset Demo」一鍵還原預設範例, so that 我能立即體驗核心功能並在測試後快速重置。
2. [x] As a 思考工作者, I want 在頂部 `Page` Tabs 列新增分頁、雙擊標籤改名與切換分頁；點擊分頁上的關閉（X）按鈕時僅將該分頁從分頁列隱藏，並可隨時從「Pages 管理清單」重新打開，而真正的「刪除 Page」則需經過確認對話框且保留最後一頁防呆保護, so that 我不會因為誤觸關閉分頁而遺失整個畫布內容。
3. [x] As a 思考工作者, I want 透過左上方 Logo 下拉選單的「New Project」建立新專案（預設名稱 `untitled`，重複名稱警告或自動遞增 `untitled1`，點擊「Create」確認建立），並可透過「Workspace」瀏覽、切換、重新命名或刪除已儲存於本機 IndexedDB 的專案, so that 我能安全管理多個離線專案。
4. [x] As a 思考工作者, I want 使用 `.neuro.json` 格式匯出備份與透過「Open Project」開啟專案，並匯出所見即所得的 `.mmd`、`SVG` 與 `PNG` 視覺檔（PNG 預設為純圖片，可選勾選嵌入專案資料）, so that 專案備份還原與純視覺分享皆穩定可靠。
5. [ ] As a 思考工作者, I want 在任意 `Page` Tab 上按右鍵開啟選單（`Rename`、`Copy`、`Paste`、`Duplicate`、`Delete`、`Move`），其中 `Copy`/`Paste` 透過系統剪貼簿支援跨專案貼上為新 Page、`Move` 可將 Page 移至其他已儲存的 Project, so that 我能高效率管理與跨專案搬移頁面。
6. [ ] As a 思考工作者, I want 直接拖曳任意 `Page` Tab 調整分頁列順序, so that 我能依思考脈絡自由排列頁面順序。
7. [ ] As a 思考工作者, I want 透過「Import Page」讀取其他 `.neuro.json` 專案檔，並勾選要匯入的一個或多個 Page（含節點、連線與 Asset）加入目前專案, so that 我能靈活複用其他專案的既有頁面。

#### 三、物件與多媒體 (Canvas Objects & Media)
1. [x] As a 畫布使用者, I want 透過左側工具列切換並建立多樣化 `Canvas Object`（Shape、Line、Text、Image、Freehand、Frame、Diagram）, so that 我能在同一張無限畫布上混合使用各種視覺元素。
2. [x] As a 畫布編輯者, I want 所有物件均採用一致的 8 向縮放把手（按住 `Shift` 等比例縮放）與 4 邊「+」連接點設計（除非有額外聲明）, so that 我能以統一的操作手感自由調整物件尺寸並建立連線。
3. [x] As a 畫布使用者, I want 透過拖拉檔案或匯入按鈕將圖片加入畫布成為 `Image` 物件（運行時二進位存於 IndexedDB Asset 表，匯出 `.neuro.json` 時轉為內嵌 Data URL；外部連結亦可存為 URL），並支援調整大小、使用 `Connector` 連接，以及透過右鍵選單的 `Replace With File` / `Replace With URL` 更換圖片, so that 我能在思考白板中自然整合截圖與視覺參考資料。
4. [x] As a 畫布使用者, I want 在手繪模式（`Freehand Draw`）繪製具擬真筆壓感的手繪塗鴉, so that 我能像在實體白板上一樣快速草繪與標註。
5. [x] As a 畫布筆記使用者, I want 文字物件（Text）預設無實體背景色（`transparent`）與無邊框，僅在選取或懸停時保留細緻高亮外框, so that 純文字標註能自然融入白板背景。
6. [ ] As a 畫布使用者, I want 在 `Image` 物件上方或下方雙擊輸入同寬標題（支援靠左、置中、靠右對齊，以及截斷隱藏、自動換行或不截斷顯示）, so that 我能為圖片加上清楚的圖說標註。
7. [ ] As a 畫布編輯者, I want `Text` 物件的四邊採用與 `Shape`、`Frame` 一致的雙層重疊「+」號四向 `Connector` 連結點（平時隱藏、Hover 顯示 `+` 號、中心精確對齊邊框交點並支援拖曳拉線與點擊快速衍生）, so that 所有 `Canvas Object` 的連線操作手感與視覺完全統一。
8. [ ] As a 畫布使用者, I want 透過獨立的 `Line` 一級工具（快捷鍵 `L`）建立純粹 1D 線段物件（無文字輸入、點選線段任一處皆可選中、端點延伸 `Shift` 鎖定方向、旋轉 `Shift` 鎖定 `0/30/45/60/90°`、支援線段顏色／線寬／線種與同 `Connector` 款式頭尾箭頭）, so that 我能高效率繪製精確的獨立線段與箭頭標註。

#### 四、連線與對齊 (Connectors & Alignment)
1. [x] As a 流程圖繪製者, I want 在 `Connector` 模式下點選既有連線進行調整（包含拖曳尾端或起點重新指向其他物件），並支援依序點擊兩個物件自動挑選最近端點進行連續連接（按 `Esc` 取消）, so that 我能靈活建立與修正物件關係。
2. [x] As a 流程圖繪製者, I want `Connector` 的線條幾何種類精簡為 `Line`（直線）、`Step`（直角折線）與 `Curve`（曲線），並可在工具列記憶預設線型、以及透過單選／多選連線的集中快速選單批次變更線型、粗度、顏色、虛線樣式與箭頭樣式, so that 連線設定直覺統一。
3. [x] As a 流程圖繪製者, I want 將 `Line Jump`（交錯跳線）作為整個畫布（`Page` / `Diagram`）層級的切換選項，開啟後所有相交的 `Connector`（無論 `Line`、`Step` 或 `Curve`）皆自動呈現跳線效果, so that 我不需把跳線當成獨立線型就能讓複雜交叉連線清晰易讀。
4. [x] As a 畫布編輯者, I want 多選物件後透過快速選單或快捷工具執行幾何對齊（靠左、靠右、水平置中、水平分散／靠上、靠下、垂直置中、垂直分散）, so that 我能一鍵把凌亂的物件排列整齊。
5. [x] As a 畫布編輯者, I want 拖移或縮放物件時在目前螢幕顯示範圍內向四個方向優先對齊最近物件的上中下／左中右邊緣與中心線，且同時對齊多條線時全部顯示參考線（放開滑鼠維持所見即所得不偏移），並可按住 `⌘` 暫時關閉自動對齊功能, so that 手動排版時能一目瞭然物件關係並精準對齊。
6. [ ] As a 流程圖繪製者, I want 雙擊 `Connector` 新增依附文字（可沿線拖曳且不超出連線範圍、支援完整文字樣式與線上／線下／線中遮罩位置）, so that 我能為每條連線加上清晰不遮擋的說明標籤。
7. [ ] As a 流程圖繪製者, I want 針對 `Line`、`Step`、`Curve` 三種 `Connector` 進行細部幾何與段長調整，並支援將端點附著於物件周圍任意位置（不限預設四個連接點）, so that 我能精細控制複雜圖表的走線與對位。
8. [ ] As a 流程圖繪製者, I want 在 `Connector` 工具模式下按快捷鍵 `C` 依 `Step → Line → Curve → Step` 順序輪詢切換線型（同步更新工具列圖示並顯示短暫線型提示），且在 `Connector` 模式下右鍵點擊 `Page` 畫布空白處時於 Context Menu 最上方主區塊顯示 `Connector` 子選單（點擊僅切換線型並關閉選單，不影響既有物件上的右鍵選單）, so that 我不需移動游標到左側工具列即可高速切換連線類型。

#### 五、工具列與 MindMap 模式 (Tools & MindMap Mode)
1. [ ] As a 畫布使用者, I want 選取工具（V）提供物件類別過濾選單（形狀、連線、文字、圖片、容器、圖表）搭配全選／取消全選按鈕與過濾提示圓點，且所有工具列彈出選單在點擊外部區域時自動收起, so that 在複雜畫布上能只選取特定類型的物件而不被誤觸干擾。
2. [x] As a 心智圖發想者, I want `MindMap` 預設採透明背景與隱藏外框（僅在 Hover、選取、編輯或 Focus 時顯示淡淡外框；若設定自訂背景／外框 Style 則固定顯示），且在 Focus Mode 內支援物件自由縮放、`Tab` 新增子節點、`Enter` 新增兄弟節點、`Arrow` 方向鍵選取切換與 `⌘ + Arrow` 微調, so that MindMap 能自然融入 `Page` 並具備與 `Page` 一致的操作手感。
3. [x] As a 心智圖發想者, I want 從工具列建立獨立的 `MindMap` 物件（預設含一個 `Main` 中心節點），並可拖曳外框獨立調整顯示區域大小而不縮放內部元素, so that 我能自由決定 MindMap 在 Page 上的佔位範圍。
4. [x] As a 心智圖發想者, I want 在 `MindMap` 範圍內透過滑鼠側滾輪獨立縮放內部內容、點擊 `Fit` 按鈕一鍵縮放至符合外框，並在內容超出外框時透過滑鼠右鍵拖移（`Reading Mode` 下亦支援左鍵拖移）、垂直滾輪或 `⇧ + 垂直滾輪` 水平捲動（遵循「滑鼠所在元件優先」原則）, so that 我能流暢檢視任意大小的 MindMap 而不影響 Page 視野。
5. [x] As a 心智圖閱讀者, I want 在 Page 上將 `MindMap` Toggle 切換為 `Reading Mode`（僅可縮放與捲動，禁止修改內容）或 `Editing Mode`（Direct Editing，可於 Page 上使用內部工具列編輯並同時看見 Page 其他物件）, so that 我能安全瀏覽或就地編修心智圖。
6. [x] As a 心智圖發想者, I want 在選中 `MindMap` 外框本身時連按兩次 `Enter`（或點擊 Focus 按鈕）進入 `Focus Editing` 獨立專注視圖（隱藏 Page 其他物件並僅顯示 MindMap 可用工具），並於 Focus 內連按兩次 `Esc` 退出, so that 我能無干擾地專注建構大型心智圖。
7. [x] As a 心智圖發想者, I want 在 `MindMap` 內部使用 `Text`、`Shape`、`Image`、`Connector`、巢狀 `MindMap` 與 `Diagram` 工具建立節點與內容（操作邏輯與 Page 一致；已選中節點時點擊 `Text`、`Shape`、`Image` 工具直接加為該節點之子節點，未選中時於畫布空白處放置）, so that 心智圖能承載多媒體與複合圖表結構。
8. [x] As a 心智圖編輯者, I want 在 `Editing Mode`（Direct Editing 與 Focus Editing）下於空白處左鍵拖曳拉出矩形選取框，並以「碰到即選中（Intersection）」規則選取相交的內部節點及兩端皆選中的自由 `Connector`（按住 `⇧` 可累加選取）, so that 我能快速多選節點進行批次操作或建立 `Summary`／`Boundary`。
9. [x] As a 心智圖發想者, I want 區分受 Layout 控制的單向父子連線 **`Branch`** 與自由連接任意節點的 **`Connector`**，拖動 Parent 時所有後代同步移動，並於懸停 Parent 前方時顯示收合／展開按鈕（遞迴隱藏或恢復所有子孫節點）, so that 階層結構保持整潔且能按需折疊細節。
10. [x] As a 心智圖發想者, I want 提供預設開啟的 `Auto Layout` Toggle，並可透過右鍵 Context Menu 為任意節點個別設定 5 種排列方向（預設 `Left to Right`、`Right to Left`、`Top to Bottom`、`Bottom to Top`、`Radial`），且新增子節點預設繼承 Parent 的 Layout 方向, so that 心智圖能兼具自動均衡排版與局部方向彈性。
11. [x] As a 心智圖發想者, I want 拖曳節點時即時預覽結構變化，支援將節點拖離成為獨立 `Floating Node`、拖入其他 Parent 底下更換歸屬、或與同層 Child 交換位置，並可於拖回原位或按 `Esc` 時取消並恢復原狀, so tha
12. [x] t 我能直覺重組心智圖架構且不怕誤操作。
13. [x] As a 心智圖發想者, I want 在 `MindMap` 空白處雙擊左鍵建立 `Floating Node`（作為獨立中心節點發展子樹），並支援透過右鍵選單指定其中一個中心節點為 **`Main`**（正中心）及觸發「回到正中心」定位並選中它, so that 一張心智圖能同時承載多個發散主題且不會迷失主軸。
14. [x] As a 心智圖發想者, I want 為 `MindMap` 設定多層級 Theme（第 1 層、第 2 層、第 3+ 層的節點外框與背景顏色），使新增各類型節點時自動套用對應層級樣式並仍允許個別覆寫, so that 不同層級的資訊具備清晰一致的視覺層次。
15. [x] As a 心智圖發想者, I want 選取單一節點或同樹體系內任意 2 個以上節點（自動回推至共同 Siblings 階層）建立 **`Summary`** 現代極簡方括號彙總（隨內部節點收合／展開自適應涵蓋範圍），並可點選後透過方向性雙邊把手拖拉擴大／縮小涵蓋範圍，且編輯、刪除或拖入任意節點作為 `Summary Node`（可繼續向下展開子節點）, so that 我能靈活將平行或跨層分支收斂成共同結論並隨時微調範圍。
16. [x] As a 心智圖發想者, I want 選取單一節點或同樹體系內任意 2 個以上節點（自動回推至共同 Siblings 階層）建立獨立 **`Boundary`** 方框物件框選節點與後代（隨收合／移動自適應調整，預設虛線外框與透明背景），支援拖拉方向性雙邊把手調整涵蓋範圍、雙擊外框添加說明標題、自訂外框／背景 Style 及使用 `Connector` 連接, so that 我能在心智圖中劃分語意區塊並隨時微調涵蓋範圍與跨區關聯。
17. [x] As a 心智圖發想者, I want 在 Focus Mode 左側 Toggle 開啟 Mermaid 編輯區並點擊 `Import` 匯入檔案（格式錯誤時報錯並詢問是否僅顯示原始碼而不渲染），且透過上方 Checkbox 啟用雙向同步（遇到非心智圖支援物件時自動忽略而不刪除）, so that 我能安全結合文字語法與視覺化白板創作。
18. [x] As a 心智圖編輯者, I want 在 `MindMap` 內多選節點時透過 `Floating Action Bar` 執行靠左、水平置中、靠右、靠上、垂直置中、靠下對齊，以及 3 顆以上節點的水平均分與垂直均分（`Auto Layout: ON` 時僅在不打破樹狀排版原則下調整獨立 `Floating Node` 與其子樹；`Auto Layout: OFF` 時可自由對齊所有未鎖定節點）, so that 我能快速整理自由節點與手動版面的視覺對齊。
19. [ ] As a 畫布使用者, I want 在 `Page` 工具列上將滑鼠 Hover 到 `Shape` 按鈕時即自動展開 `Shape` 子選單、移除每個子項目右側的 `+` 新增按鈕（點擊子項目即切換預設形狀並保持在 `Shape` 模式），且在按下 `R` 切換至 `Shape` 工具後右鍵點擊 `Page` 畫布空白處時於 Context Menu 最上方主區塊顯示 `Shape` 子選單（點擊僅切換形狀並關閉選單）, so that 我能不中斷繪圖視線地快速選用各種形狀。
20. [ ] As a 心智圖發想者, I want 在 `MindMap` 編輯模式下（未選取內部節點或僅選取 `MindMap` 外框時）支援與 `Page` 一致的完整工具快捷鍵（`V` / `R` / `T` / `C` / `I` / `D` / `M`，單選內部節點時維持既有直接打字編輯），於 `MindMap` `Connector` 模式下按 `C` 輪詢切換 `Step → Line → Curve`，且於 `MindMap` 右鍵 Context Menu 中 Hover 至具備子選單的工具（`Shape` / `Connector`）時自動展開其子選單, so that `MindMap` 內部與 `Page` 具備一致的高效率鍵鼠操作體驗。
21. [x] As a 畫布與心智圖使用者, I want 在 `Page` 上的 `MindMap` 容器四個邊中心使用與 `Shape` 相同的雙層「+」連接點（支援拖曳連線與點擊快速生成標準 `160×60` `Shape` 節點），並將 `MindMap` 容器標題左側的圓點替換為專屬 `MindMap` 圖示（靛藍色系）, so that `MindMap` 在 `Page` 上的連線互動與視覺辨識度與其他畫布物件一致。
22. [x] As a 心智圖編輯者, I want 在 `MindMap` 內以 `⇧`／`⌘` 點選或框選多個節點後，按住其中任一個已選節點拖曳即整組一起移動並保持多選，且群組拖曳與單一節點拖曳一致地支援結構操作與相同的即時預覽（綠色 Drop Target／Attach 高亮、青色插入位置／Swap 預覽、`Floating` 脫離預覽）：（1）拖到某個節點上放開，所有「最上層被選節點」（沒有被選祖先者）各自連同子樹成為該節點的子節點、離開原 Parent 並保留相對順序，拖到被選節點自己或其子孫上不允許；（2）多個被選兄弟節點拖到兄弟之間，整組作為一個連續區塊插入該位置並保留相對順序；（3）`Auto Layout: ON` 時拖到空白處，每個最上層被選 `Branch` 節點連同子樹脫離 Parent 成為 `Floating Node`，彼此相對位置不變；（4）不同 Parent、或 `Floating Node` 加 `Branch` 節點的混合選取皆適用（全部離開原 Parent，再依落點成為 `Floating`、加入新 Parent，或在同一 Parent 下重排）；`Auto Layout: OFF` 時結構操作（加入其他節點、換排序、脫離成 `Floating`，單一節點與群組皆同）只改變 `Branch` 連接線，被拖曳的節點（連同子樹隨根節點剛性移動、群組保持原有形狀）精準落在滑鼠放開的位置，不重新排版被拖曳節點或任何其他節點，預覽也只呈現 `Branch` 連接線的新增／移除與目標節點高亮（綠色／青色高亮框框住目標節點本身，而非重新排版後的預計位置），未命中結構落點的拖曳仍為每個被選節點連同子樹一起移動；`Auto Layout: ON` 時未命中結構落點的短距離拖曳不改變 `Branch` 節點位置；`⌘` 於拖曳中按住時與單一節點一致（抑制結構預覽，放開時 `Branch` 節點脫離為 `Floating`）；`Esc` 取消整個拖曳且不改變任何資料；已上鎖節點不移動、不換 Parent；`Summary`／`Boundary` 跟隨被移動的節點；單純點擊（未移動）已選節點則收斂為單選，且一次拖曳為單一 Undo 步驟, so that 我能整批搬移與重組節點，而不必逐一拖曳。

#### 六、佈局、群組與容器 (Layout, Logical Group & Frame)
1. [x] As a 畫布編輯者, I want 每個物件只保留一個 `Lock` 屬性（取代原本的 `auto-elk` / `manual` / `fixed` 三態標籤）；當 `Lock = true` 時，物件完全鎖定不可被滑鼠移動且不受 `Auto Layout` 影響，並可透過快速選單上的鎖頭圖示一鍵切換鎖定／解鎖, so that 我不用費心理解三態模式就能精準保護固定位置的元素。
2. [x] As a 架構圖繪製者, I want 在 `Page` 主畫面預設採自由手動排版，並提供「Auto Layout」按鈕進行 **One-shot** 自動排版（同時調整未鎖定物件位置與 `Connector` 走線，排完後可隨意手動微調），且主畫面的排版完全不會影響 `Diagram` 內部排版, so that 我能一鍵整理整個頁面的結構同時保有微調自由。
3. [x] As a 架構圖繪製者, I want 每個 `Diagram` 內部擁有獨立的佈局控制區：提供 **Auto Layout** 按鈕（One-shot 單次排版）與 **Continuous** 核取方塊（勾選後只要手動調整就自動依新位置持續平衡重排），且僅作用於該 `Diagram` 內部物件, so that 每個圖表區塊都能獨立決定要手動調整還是持續自動平衡。
4. [x] As a 畫布編輯者, I want 使用 `⌘G` 切換選取物件的「群組（`Logical Group`）」或「取消群組」；Hover 群組任一元件時預覽群組外框，單擊即全選並可立即整組拖曳移動，雙擊內部元件則進入群組內單獨編輯模式（保留群組外框，可單擊切換操作群組內物件，點選群組外或按 `Esc` 退出），未選中時預設無背景色但可設定群組框的外框與背景色 Style，且群組不可收合, so that 我能彈性綁定多個既有關聯物件並兼顧整組移動與組內細調。
5. [x] As a 畫布編輯者, I want 建立 `Frame` 容器並在 `Page` 中規劃獨立區塊（亮色預設白色背景）：僅點選／拖曳標題列時選中或移動 `Frame`（非標題列區域與一般畫布同樣可點選與框選物件，選中 `Frame` 時不遮擋內部物件），移動 `Frame` 時內部物件隨同移動，縮放 `Frame` 時自動收納或釋出物件，刪除 `Frame` 時僅移除容器並保留內容（右鍵選單另提供 `Delete with Content` 連同內容刪除），並支援收合（Fold）與四向連接點, so that 我能先劃分功能區塊並無阻礙地編輯內部元素。
6. [ ] As a 畫布編輯者, I want 將任意 `Canvas Object`（含 `Diagram` 與巢狀 `Frame`，並禁止拖入自身或子孫 `Frame` 造成循環）拖曳進 `Frame` 時維持正確的父子拓撲順序與遞增 `Z-Order`（不再因相對座標誤判或背景遮罩而消失），且外層 `Frame` 收合（Fold）時遞迴隱藏所有子孫物件並在展開時保留內層 `Frame` 各自的收合狀態, so that 多層容器收納與組織架構圖時穩定可靠。
7. [x] As a 架構圖繪製者, I want 在 Header 以單一整合的 `Auto Layout` 控制（按鈕 + 緊鄰的 Pop-out Menu，與 `Diagram` 共用同一元件）操作 `Page` 的排版：按鈕觸發單次排版並閃 `1s`、`Continuous` 開啟時常駐亮色；Pop-out Menu 集中設定 `Line Jump`、`Connector` 線型（Step / Curve / Line）、`Spacing`（Compact / Normal / Spacious）、`Floating`（不排列 / 集中）、`Continuous` 與 `Layout Direction`（`TB` / `LR` / `BT` / `RL`），且這些設定都**持久保存**在 `Page`（重新整理、匯出／匯入 `.neuro.json` 後仍在；舊專案缺欄位時使用預設值：`TB`、`Continuous` 關、`Floating` 不排列、`Step`、`Normal`、`Line Jump` 開）, so that `Page` 與 `Diagram` 的排版體驗一致，且不必每次重設方向。原 Header 的 `Auto-ELK`、方向下拉與 `Line Jump` 三個分散控制一併移除，統一稱為 `Auto Layout`。
8. [x] As a 架構圖繪製者, I want `Page` 的 `Continuous` 開啟時，新增／刪除物件、新增／刪除／重接 `Connector` 與貼上之後自動依 `Page` 的設定重新排版（鎖定物件仍是固定障礙物），且「一次操作＋其自動排版」只算一個 Undo 步驟；把 `MindMap` 內容貼到 `Continuous` 為開啟的 `Page` 時以 `Page` 的方向與 `Auto Layout` 為準，未開啟則維持復刻 `MindMap` 原本的排版, so that 我能用同一個設定決定整頁是要手動排還是持續自動平衡。

#### 七、介面、樣式與 Z-Order (UI Layout, Style & Z-Order)
1. [ ] As a 畫布使用者, I want 畫布右下角放置縮放與全螢幕控制列（放大、縮小、Fit View / 全螢幕），左下角放置狀態與快捷鍵提示清單, so that 視窗操作符合直覺且不遮擋主畫布。
2. [x] As a 應用使用者, I want 系統預設採用亮色風格（亮灰色背景），並可透過右上角 Settings 按鈕開啟設定彈窗（保留 General 與 About 分頁），在 General 分頁即時切換亮色／暗色主題並自動持久化, so that 介面符合個人視覺偏好。
3. [ ] As a 應用使用者, I want 左上方圓形 Logo 下拉選單整合 `New Project`、`Workspace`、`New Page`、`Open Project (.neuro.json)` 與 `Import Page` 且不遮擋左側工具列, so that 專案與頁面入口集中且導覽清晰。
4. [x] As a 畫布編輯者, I want 單選物件（Shape / Text / Image / Frame / Diagram / Group / Connector）時於上方顯示橫向快速選單，多選時於包圍外框上方僅顯示單一集中式快速選單並強制置於絕對最頂層（`z-[99999]`）, so that 快捷設定永遠完整可視、絕不被畫布元素遮擋。
5. [ ] As a 畫布編輯者, I want 透過快速選單調整物件的 `Style`（包含：**物件背景色**、**文字顏色**、**線條顏色**、**線條粗度**，以及形狀切換、字級、對齊與透明度）, so that 我能清晰區分不同層級與類型的視覺元素。
6. [x] As a 畫布編輯者, I want 透過快速選單調整物件的 **`Z-Order`**（移至頂層、移至底層、上移一層、下移一層）, so that 重疊物件的前後遮罩順序符合預期。
7. [ ] As a 畫布編輯者, I want 在所有具備文字或標題的區域（`Text`、`Shape`、`Frame` 標題、`MindMap` 標題與內部節點／`Boundary`／`Summary`、`Diagram` 標題與內部節點，並作為共用文字樣式契約供 `Image` 圖說與 `Connector` 依附文字沿用）皆能透過統一的 `Floating Action Bar` 調整文字 **大小**（`S / M / L / XL` 預設按鈕搭配 `- / +` 微調或數值輸入，約 `10~72px`）、**顏色**（保留預設文字色票並附帶自訂色碼 Color Picker）與 **6 向對齊**（水平左／中／右 × 垂直上／中／下，標題列於標題區域高度內對齊）, so that 全系統所有文字排版皆具備一致且完整的視覺控制能力。

#### 八、復原與重做保證 (Undo / Redo Reliability & Atomicity)
1. [x] As a 畫布編輯者, I want 按 `Tab` / `Enter` 產生節點與連線、拖曳移動位移、批次刪除（`Delete` / `Backspace`）與橡皮擦手勢皆視為單一原子交易, so that 按一次 `⌘Z` 就能完整復原，按 `⌘⇧Z` 也能一併重做。
2. [x] As a 畫布編輯者, I want 切換／隱藏 `Page`、選取物件或連線、DOM 自動尺寸測量（ResizeObserver）與 Mermaid 雙向同步回音皆不產生歷史紀錄也不清除 Redo 堆疊, so that 檢視與背景機制不會破壞原本的復原／重做脈絡。
3. [x] As a 多專案使用者, I want 新建、切換或匯入專案時自動清空歷史紀錄, so that 不同專案的歷史狀態絕不互相污染。

#### 九、Diagram 與雙向同步 / 匯出 (Diagrams, Mermaid Sync & Export)
1. [x] As a 架構圖繪製者, I want `Diagram` 在 `Page` 上採用與 `MindMap` 一致的 Light／Dark 自適應透明表面（Hover／選取時顯示外框，可自訂背景／邊框 `Style`）、4 邊 `+` `ConnectorHandles` 與獨立 Viewport 縮放／捲動（含 `Fit` 按鈕）, so that `Diagram` 能自然融入淺色與深色 `Page` 並維持一致的外框互動手感。
2. [x] As a 架構圖繪製者, I want `Diagram` 支援 `Reading`、`Editing`（Page Direct Editing，作用中時直接共用 `Page` 左側完整工具列；點擊外部空白處回到 `Page` 層級）與 `Focus`（全螢幕左側完整工具列）三態操作，且內部承載獨立隔離的 `DiagramDocument`（拖動外框或執行 `Page` `Auto Layout` 時互不影響）, so that 我不需每次都進全螢幕就能就地使用完整繪圖工具編修圖表。
3. [x] As a 架構圖繪製者, I want 在 `Diagram` 控制列點擊 `Auto Layout` 時按鈕變色 `1s` 暗示觸發 ELK 排版、若 `Continuous` 為 `true` 則維持觸發亮色，並可透過緊鄰的 **Auto Layout Pop-out Menu** 集中設定 `Line Jump`（跳線）、`Connector` 連接線類型、`Spacing`、`Continuous` 與 `Layout Direction`（`TB` / `LR` / `BT` / `RL`）, so that 我能快速調整排版參數並即時獲得視覺回饋。
4. [x] As a 架構圖繪製者, I want 在 Page Direct Editing 與 Focus 模式下都能透過 Toggle 按鈕在畫布**右側**開關 Mermaid 編輯面板（新建預設關閉），面板工具列以精簡 Icon 提供 `Open`（匯入）、`Save`（存檔或另存）、`Save As`（另存新檔）、`→`（Mermaid 同步至 Canvas）、`←`（Canvas 同步至 Mermaid）與 `Sync`（即時雙向同步開關）, so that 我能依需求自由選擇純視覺繪圖或搭配 Mermaid 語法編修。
5. [x] As a 架構圖繪製者, I want Mermaid 僅對應 `Shape`、`Text`（匯出 fallback 為矩形節點）、`Frame`（`subgraph` 與 `direction`）與 `Connector`，而 `Image`、`Freehand`、`Line` 與巢狀 `Diagram`／`MindMap` 屬於純畫布補充元素（匯出 Mermaid 時捨棄、開啟雙向同步時透過 ID 對帳非破壞性保留既有座標／`Style`／`Lock` 與範圍外物件，語法錯誤時保留畫布）, so that 我能在圖表中自由混用豐富視覺元素而不被 Mermaid 語法限制或誤刪。
6. [x] As a 架構圖繪製者, I want 在 `Mermaid` Toggle 按鈕旁的 **Mermaid Pop-out Menu** 中選擇 `Mermaid Type`（預設 `Flowchart`，預留 `Sequence`／`State`／`Class` 擴充）與切換 **`純 Mermaid 模式`（Pure Mermaid Mode）**（勾選前若畫布存在範圍外物件，先發出警告並高亮顯示將移除的物件，經確認後才移除並限制工具列僅開放該類型支援的工具）, so that 我能確保產出的圖表 100% 符合純 Mermaid 語法規範。
7. [x] As a 架構圖繪製者, I want `Diagram` 內部的物件（`Shape`、`Text`、`Image`、`Line`、`Frame`、巢狀 `Diagram`／`MindMap`）在 `Editing` 與 `Focus` 兩態都與 `Page` 上的同類物件行為與樣式一致：具備 4 角 Resize 點與 4 邊 `+` `ConnectorHandles`、可拖拉改變大小（`Line` 拖拉端點）、可用 `Tab`／`Enter`／直接輸入／`Space` 追加內容與快捷鍵選工具、物件上方顯示 `Floating Action Bar`（節點與 `Connector` 的 Bar 皆有拖曳把手，拖移後固定於該畫布座標）、可用滑鼠左鍵框選、可調整 `Connector` 並雙擊 `Connector` 新增依附文字標籤，且按鍵只作用於該 `Diagram` 內部、不會在 `Page` 新增物件, so that 我在 `Diagram` 內與在 `Page` 上使用同一套熟悉的操作，不必重新學習。
8. [x] As a 架構圖繪製者, I want 在 `Page` 上選中 `Diagram` 後連按兩次 `Enter` 進入 `Focus` 全螢幕編輯、並於 `Focus` 內連按兩次 `Esc` 退出（`Focus` 與 `Page` 顯示同一個視圖：進入時以同一中心與等比放大保留 `Page` 上看到的範圍，只是畫面變大並多了工具列；Focus 內縮放（滾輪／Pinch）只作用於畫布內部，左側工具列、標題列與上方工具列不會被放大，離開時還原 `Page` 視圖，與 `MindMap` 一致；與 `MindMap` 相同的連按判定與時間窗；`Esc` 若先用來取消連接模式、群組內編輯、拖曳或文字編輯等其他狀態則不計入連按；`Diagram` 內的 `Diagram` 同樣以連按兩次 `Enter` 進入、連按兩次 `Esc` 退出一層）, so that 我能只用鍵盤從 `Page` 快速進出圖表編輯，且不會因單次誤觸而離開目前畫面。
9. [x] As a 架構圖繪製者, I want 新建物件在 Mermaid 文字中使用「類型縮寫 + 流水號」的短 ID（如 `rec_1`、`dia_2`），建立後固定不變（改名、排序、刪除都不改變）且流水號只增不減，匯入的 Mermaid 與既有 `Diagram` 則保留原 ID（Mermaid 編輯器內長行不換行，可用滑鼠側滾輪／水平滾輪左右捲動；面板的 `→`／`←` 同步按鈕箭頭指向其目標：面板在右側，`←` 同步至 Canvas、`→` 同步至 Mermaid）, so that Mermaid 文字簡短好讀、手動編修後對帳仍保留座標／`Style`／`Lock`。
10. [x] As a 架構圖繪製者, I want 拖拉 Mermaid 面板左側邊緣調整面板寬度（Page 與 Focus 皆可，有合理的最小／最大寬度），並在編輯器中以滑鼠側滾輪（含驅動程式將側滾輪對應為 `Ctrl` + 垂直滾輪者）／水平滾輪／觸控板水平滑動（含帶 `Shift`、`Ctrl`、`Cmd` 或微小垂直位移的形式；於 Page 與 Focus 任何檢視下皆然）左右捲動長行（不自動換行、由編輯器自行處理，不被畫布縮放或平移搶走，也不觸發瀏覽器上一頁手勢；游標在畫布區域時側滾輪仍縮放畫布）, so that 長 Mermaid 文字也能舒適閱讀與編輯。
11. [x] As a 架構圖繪製者, I want 在 `Auto Layout` Pop-out Menu 選擇如何處理 `Floating Object (Diagram)`（沒有任何 `Connector` 相連的物件）：「不排列」讓其留在原地並視為固定障礙物、「集中」則在有連線物件排版完成後整齊排進空位，且 `Continuous` 每次自動排版也套用同一設定, so that 零散物件不會干擾或被捲入有連線圖的排版。
12. [x] As a 架構圖繪製者, I want `Diagram` 內的 `Image` 與 `Page` 上一樣可雙擊新增 `Caption`（行內編輯）、在 `Floating Action Bar` 調整位置／對齊／溢出樣式，並在匯出 SVG／PNG 時包含 `Caption`, so that 圖表內的圖片也能附上圖說。
13. [x] As a 架構圖繪製者, I want 在 `Diagram` 內拖拉或縮放 `Frame` 外框變大時自動納入範圍內的物件、縮小時釋出範圍外的物件（與 `Page` 相同）, so that 我能用調整外框的方式整理分區。
14. [x] As a 架構圖繪製者, I want 在 `Diagram` 內從 `+` 控制點拖出 `Connector` 時即時預覽連線（依目前連接線類型走線，並吸附到游標下物件最近的一側）, so that 放開前就能確認連線結果。
15. [x] As a 架構圖繪製者, I want 在 `Diagram` 內多選物件時顯示整體外框，並支援與 `Page` 相同的 `Logical Group`：`⌘G` 切換群組、Hover 預覽群組外框、單擊選取整組、雙擊進入組內單獨編輯（`Esc` 退出），以及在 `Floating Action Bar` 設定群組外框與背景色, so that 我能在圖表內綁定並整組操作相關物件。
16. [x] As a 架構圖繪製者, I want 在 `Diagram` 內可將 `Frame` 收合（Fold）成標題列，遞迴隱藏所有子孫物件並保留內層 `Frame` 各自的收合狀態, so that 我能暫時收起細節專注於大局。
17. [x] As a 架構圖繪製者, I want 對 `Diagram` 內的 `Diagram` 也能進入 `Focus`（連按兩次 `Enter`；Focus 標題列顯示麵包屑路徑，連按兩次 `Esc` 退一層）, so that 巢狀圖表可獨立專注編輯並能回到上一層。
18. [x] As a 畫布編輯者, I want `Page` 與 `Diagram` 共用同一個「最後使用的工具」（僅本次工作階段有效、不寫入 `.neuro.json`），在任一處雙擊空白處都生成該物件, so that 無論在哪個畫布層級，雙擊的行為都一致。
19. [x] As a 架構圖繪製者, I want 在 `Diagram` 內選中單一 `Frame` 時於 `Floating Action Bar` 設定該 `Frame` 自己的排版方向（繼承／TB／LR／BT／RL），讓 `Auto Layout` 依該方向排列 `Frame` 內的物件並把整個 `Frame` 視為外層的一個區塊，且 Mermaid 匯出／匯入以 `subgraph` 內的 `direction` 往返（新 `Frame` 的 Mermaid ID 縮寫為 `sg`）, so that 同一張圖裡不同分區可以橫向或縱向各自排列。注意：Mermaid 官方渲染器在 `subgraph` 內節點與外部有連線時會忽略 `subgraph` 的 `direction`，Creative-Neuro 畫布不受此限（見 ADR-0006）。

---

### Phase 2: AI 自然語言共創、圖層系統與雲端桌面擴充 (Planned)

#### 一、AI 輔助與自然語言繪圖 (AI & Natural Language)

> 詳細規劃與驗收條件見 #57；尚未決定要做的想法記在 #247。核心概念：不用多開一個軟體，就同時擁有 LLM 大腦與繪圖軟體。從裡面（內建 AI）不必打開其他 AI 軟體，從外面（MCP）不必打開 Neuro，兩者共用同一套畫布工具。

**Epic 01 畫布工具（P0，無介面，內建 AI 與 MCP 共用）**
1. [ ] As a 畫布使用者, I want AI 讀取目前 `Page` 的精簡摘要（物件類型、ID、文字、位置、尺寸、`Style`、`Lock`、`Connector` 兩端、`Logical Group`、`Frame` 父子關係與 `Diagram` / `MindMap` 內部結構），並可只讀指定範圍, so that AI 能理解我正在編輯的畫布。
2. [ ] As a 畫布使用者, I want AI 在 `Page`、`Diagram` 與 `MindMap` 內建立、修改與刪除 `Shape`、`Text`、`Image`、`Connector`、`Logical Group`、`Frame`、`Diagram`、`MindMap` 等所有物件, so that AI 能依我的需求動手畫圖與調整。
3. [ ] As a 畫布使用者, I want AI 移動、對齊與調整間距與 `Z-Order`，並以參數呼叫既有的 `Auto Layout`（不自行計算座標）, so that AI 畫出的內容整齊好讀。
4. [ ] As a 畫布編輯者, I want AI 一次批次執行多個操作並逐一回報結果，修改 `Lock` 物件一律被拒絕，且一次回應的全部修改合為一個 Undo 步驟, so that 我能安心讓 AI 動手，不滿意時按一次 `⌘Z` 就能還原。

**Epic 02 內建 AI 對話（P0）**
5. [ ] As a 思考工作者, I want 在 App 內的對話面板以文字或語音輸入（說完轉成文字送出）與 AI 多輪對話，並看到 AI 做了哪些修改、可一鍵復原, so that 我不必切換到其他 AI 軟體就能完成繪圖。
6. [ ] As a 思考工作者, I want AI 在對話中理解我指稱的物件並直接修改目前畫布（而非整張重畫），同時我仍可用滑鼠鍵盤操作, so that 我能與 AI 即時共同編輯。

**Epic 03 AI 繪圖與編輯（P1）**
7. [ ] As a 思考工作者, I want 以自然語言描述圖形，由 AI 判斷用 `Page` 物件、`Diagram` 或 `MindMap` 建立並自動排版（在 `Diagram` 內與 Mermaid 面板同步）, so that 我能快速產出可繼續編輯的初稿。
8. [ ] As a 思考工作者, I want 以一句話修改既有圖形的節點、`Connector`、文字、`Style` 與位置，並保留我的手動調整與 `Lock`, so that 我能快速調整內容與結構。
9. [ ] As a 思考工作者, I want 在 `MindMap` 節點上按右鍵選「AI 延伸」（對話面板打開並預填延伸請求，按 Enter 送出），或在對話中指定數量請 AI 腦力激盪（沒選節點時先建立中心節點），AI 參考上層路徑、兄弟與既有子節點往外延伸, so that AI 能一次長出我要的發想分支。
10. [ ] As a 思考工作者, I want 請 AI 以圖形的結構資料分析邏輯缺漏與不合理之處，並由我決定是否套用建議, so that 我能改善圖形的完整性。

**Epic 04 AI 圖片（P1）**
11. [ ] As a 內容創作者, I want 以文字描述與參數（比例、風格、透明背景）生成圖片並直接成為畫布上的 `Image` 物件, so that 我不必上網找素材或切換到其他生成工具。
12. [ ] As a 內容創作者, I want 選擇畫布上的 `Image` 請 AI 重新生成或依需求修改，並保留原圖以便比較, so that 我能快速調整素材。

**Epic 05 MCP（P2，形式待 Epic 01、02 穩定後決定）**
13. [ ] As a 外部 AI 使用者, I want 在 Claude Desktop、Gemini、ChatGPT 等外部 AI 中透過 MCP 讀取與操作 Neuro 畫布，結果存進 Neuro 專案並回傳可打開該專案的連結, so that AI 畫的圖不會隨對話消失，且能在 Neuro 中二次編輯並自動保存。

**Epic 06 圖片轉可編輯圖形（P1）**
14. [ ] As a 畫布使用者, I want 在流程圖或心智圖的 `Image`（JPEG、PNG、SVG 等）上按右鍵選「圖片轉圖形」，選擇 `Diagram`、`MindMap` 或自動判斷，在背景轉換完成後於並排預覽中微調，確認後由轉換結果取代原圖, so that 我能二次編輯手上只有圖片的圖形。

#### 二、進階畫布圖層、變形與多媒體 (Layers, Transform & Rich Media)
1. [ ] As a 畫布編輯者, I want 使用完整的 **圖層（Layer）面板** 管理不同圖層的顯示／隱藏、鎖定與跨層分類（獨立於單純的 `Z-Order` 疊放順序）, so that 超大型複雜畫布能分層管理。
2. [ ] As a 畫布編輯者, I want 每個 `Canvas Object` 支援 **`Rotation`（旋轉角度）** 屬性與旋轉把手操作（按住 `Shift` 自動對齊 15° 倍數角度，並同步更新連接點與選取外框幾何）, so that 我能自由調整物件角度以呈現更具彈性的視覺構圖。
3. [ ] As a 畫布使用者, I want 在畫布中嵌入互動式多媒體物件（如嵌入 YouTube 影片連結並於物件內支援播放／暫停／快轉功能）, so that 白板能承載更多元的參考素材。

#### 三、雲端分享與原生桌面端 (Cloud & Desktop)
1. [ ] As a 內容創作者, I want 串接雲端儲存（Supabase）一鍵產生互動式 Embed URL, so that 我能將畫布嵌入 Obsidian、Notion 或網頁投影片中展示。
2. [ ] As a 桌面端使用者, I want 透過 Tauri 2.0 使用 macOS / Windows 全螢幕無干擾原生桌面應用程式（若未來支援大量本地影音檔可擴充 `.neuro.zip` 封裝格式）, so that 我擁有獨立且極致的本地桌面體驗。

---

## Implementation Decisions

- **統一 Scene Graph 與五層架構（Bottom-Up 5-Layer Architecture）**：
  - 採用 `Project → Board → Page → Canvas → CanvasObject` 扁平化結構，統一以 `@xyflow/react` 嵌套容器實現 `Frame`、`sub-graph` 與 `Diagram`（包含 `Flowchart Mode` 與 `MindMap Mode`）。
  - Layer 1（Types, Store, IndexedDB Persistence & Asset Store）→ Layer 2（Mermaid AST, ELK, MindMap Symmetric Layout, AABB Collision, Line Jump Geometry）→ Layer 3（Canvas, Objects, Connectors, Freehand, Alignment Guides）→ Layer 4（CodeMirror 6 & FocusDiagramModal）→ Layer 5（Workspace Header, PageTabs/Manager, Toolbar, Shortcuts, Exporter）。
- **簡化佈局模型與 `Lock` 機制（詳見 ADR-0001）**：
  - 移除物件層級的 `auto-elk` / `manual` / `fixed` 三態切換，所有 `CanvasObject` 僅保留 `Lock`（boolean）。`Lock = true` 時禁用拖移並跳過 Auto Layout。
  - `Page` 與 `Diagram` 提供對等的 `Auto Layout`（One-shot）與 `Continuous` 設定，且兩者作用域完全隔離；`Page` 的方向、`Continuous`、`Floating`、`Connector` 線型、`Spacing`、`Line Jump` 持久保存於 `Page`（`layoutDirection` / `continuousLayout` / `floatingLayout` / `connectorRouting` / `layoutSpacing` / `lineJump`，缺欄位視為預設值），Header 以與 `Diagram` 共用的單一 `Auto Layout` 控制操作（#115）。
- **MindMap 作為獨立畫布物件（詳見 ADR-0004，取代 ADR-0002）**：
  - `MindMap` 提升為工具列中的獨立一等公民物件，支援 Reading / Direct Editing / Focus 三態、外框與內容獨立縮放/捲動、多中心節點（`Main` 與 `Floating Node`）、多類型節點（含巢狀 `MindMap` 與 `Diagram`）、`Branch` 與 `Connector` 分離、5 種可繼承 Layout、多層級 Theme、`Summary` 與獨立 `Boundary` 物件，以及 Focus Mode 左側可選的 Mermaid 匯入與非破壞性雙向同步；一般 `Page` 仍保留普通節點的 `Tab` / `Enter` 衍生行為。
- **Diagram 重設計：獨立 `DiagramDocument`、三態互動與嚴格 Mermaid 作用域（詳見 ADR-0006）**：
  - `Diagram` 採用獨立隔離的 `DiagramDocument`（`nodes`、`edges`、`viewport`、`mode`、`diagramOrientation`、`continuousLayout`、`lineJumpsEnabled`、`connectorRouting`、`layoutSpacing`、`mermaidPanelOpen`、`pureMermaidMode`、`mermaidType`），在 `Page` 上採 Light/Dark 自適應透明表面、4 邊 `+` 連結點與 `Reading` / `Editing`（作用中時共用 `Page` 左側工具列）/ `Focus` 三態（新建預設為 `Editing`、`mermaidPanelOpen: false`、`pureMermaidMode: false`、`mermaidType: 'flowchart'`、`continuousLayout: false`、方向 `TB`）。
  - `Auto` 按鈕支援 `1s` 觸發變色回饋（`Continuous=true` 時維持亮色），緊鄰提供 **Auto Layout Pop-out Menu** 整合 `Line Jump`、`Connector` 線型、`Spacing`、`Continuous` 與 `Layout Direction`。
  - 無論在 Page Direct Editing 或 Focus 模式，右側皆可 Toggle 開關 Mermaid 面板（含 `Open`、`Save`、`Save As`、`→`、`←`、`Sync` 精簡圖示按鈕）；緊鄰提供 **Mermaid Pop-out Menu**（`Mermaid Type` 下拉選單與 `純 Mermaid 模式` Checkbox，開啟純模式前先檢查並警告高亮將移除的範圍外物件，經確認後才切換並限制工具列）。
  - Mermaid 嚴格限定對應 `Shape`、`Text`（匯出 fallback 為矩形）、`Frame`（`subgraph`，支援跨區連線與分區 `direction`）與 `Connector`；`Image`、`Freehand`、`Line` 與巢狀容器匯出時捨棄、即時同步時非破壞性保留。
- **Group vs Frame 嚴格區分**：
  - `Logical Group` 採用 `groupId` 邏輯綁定（`⌘G` 切換），選中任一成員即全選移動與設樣式，支援群組外框與背景色 Style，不可 Fold。
  - `Frame` 採用父子巢狀歸屬，預設有獨立背景色，拉大範圍自動收納被包圍物件，移動時相對座標同步移動，可單獨點選內部物件，支援 Fold 收合為標題列。
- **Line Jump 與 Z-Order 詞彙**：
  - `Line Jump` 改為 `Page` / `Diagram` 層級選項；`Connector` 僅保留 Straight、Smoothstep、Bezier。
  - 物件前後疊放統一使用 `Z-Order`（`zIndex`），`Layer` 保留給 Phase 2 圖層面板。
- **Page Tab 生命週期與資產儲存（詳見 ADR-0003）**：
  - `Page` 新增隱藏狀態（`isOpenInTabs` 或對應視圖清單），關閉 Tab 僅隱藏、刪除 Page 才真正移除。
  - 專案匯入/匯出統一採 `.neuro.json`；圖片二進位運行時存於 IndexedDB 獨立 Asset 表，匯出 `.neuro.json` 時轉為內嵌 Data URL。
- **統一文字 `Style` 契約與元件對齊一致性**：
  - 在 `NodeStyle` 與節點／容器資料契約中補齊垂直對齊屬性（`verticalAlign`: `'top' | 'middle' | 'bottom'`），並與 `fontSize`、`color`、`textAlign` 共同作為全系統（`Page` 物件、`Frame`/`MindMap`/`Diagram` 標題與內部節點、`Boundary`、`Summary`）共用的文字排版介面；`Page` 與 `MindMap` 的 `Floating Action Bar` 需提供對等的字級微調（`S/M/L/XL` + `-/+` 或數值輸入）、預設色票 + 自訂色碼選擇器及 6 向對齊控制。
  - `Text` 與 `Page` 上 `MindMap` 容器的四邊 `Connector` 連結點統一共用與 `Shape`/`Frame` 相同的雙層重疊 `+` 號連結點元件與中心邊框交點定位（點擊 `+` 於對應方向生成標準 `160×60` `Shape` 節點並連線）；`MindMap` 容器標題左側統一採用專案 `MindMap` 專屬圖示（靛藍色系）取代原本的圓點。
- **多層 `Frame` 巢狀收納與拓撲渲染順序**：
  - 畫布節點輸出層必須對 `Frame` 與其後代進行父先於子（Parent-before-Child）的拓撲排序，並確保子孫節點（含 `Diagram` 與巢狀 `Frame`）的 `Z-Order` 嚴格高於父層 `Frame`，同時防止循環父子指派；外層 `Frame` 收合（Fold）時遞迴隱藏後代並保留內層 `Frame` 獨立收合狀態。
- **工具列 Hover 與情境式右鍵子選單 / `C` 輪詢**：
  - `Page` 工具列的 `Shape` 按鈕改採 Hover 展開子選單並移除子項 `+` 按鈕；全域與 `MindMap` 快捷鍵分派器對齊 `V / R / T / C / I / D / M` 工具切換，並在 `connect` 模式下支援重複按 `C` 依 `Step → Line → Curve → Step` 輪詢切換且附帶狀態提示。
  - 畫布右鍵 Context Menu 在 `Page` 空白處依目前作用工具（`Shape` / `Connector`）於最上方主區塊插入對應子選單；`MindMap` 右鍵 Context Menu 則支援 Hover 展開 `Shape` / `Connector` 工具子選單。

- **AI 共用畫布工具與 Gemini（Phase 2，#57）**：
  - 內建 AI 與未來的 MCP 共用同一份畫布工具定義（名稱、說明、JSON Schema 參數）與執行邏輯，工具定義不依賴任何 provider；執行前一律驗證參數。
  - 工具以領域語言操作，經既有 Store action 執行，遵守 `Lock`，每批修改為一個 Undo 步驟，對話面板可一次復原整次回應；讀取回傳精簡摘要以控制 token 用量；自動排版沿用 ELK，AI 只決定參數。
  - 目前固定使用 Gemini（文字、語音輸入、圖片生成與編輯、圖片辨識共用一把 Key）。前端只呼叫自家的 AI 代理 `/api/ai`，由代理加上 Key 轉送；Key 只放在伺服器端的環境變數（開發時為 git 忽略的 `.env.local`，上線時為託管平台的 secret，變數不加 `VITE_` 前綴），不出現在程式碼、前端打包檔、瀏覽器、專案、`.neuro.json` 或任何匯出檔。上線前先完成登入，代理只接受已登入的請求；之後改為訂閱制（見 #247）。
  - Mermaid 維持匯入／匯出與 `Diagram` 同步格式（ADR-0006），AI 產生的內容一律轉為原生物件。
  - MCP 的形式（本機橋接程式或 Tauri 桌面版）待畫布工具與內建 AI 穩定後決定；「帳號、雲端專案、從任何地方點連結打開」依賴 Phase 2 的雲端功能。

---

## Testing Decisions

- **測試原則**：所有測試僅驗證公開介面（Store Actions、純函數引擎 API、快捷鍵分派器、真實瀏覽器 DOM 行為）的可觀察輸出與狀態變化；Mock 僅限外部邊界（如 IndexedDB 或瀏覽器環境）。
- **分層測試策略**：
  1. **核心演算法純函數測試（Engine Tests）**：驗證 Mermaid AST 對帳、ELK 佈局、MindMap 對稱平衡演算法、AABB 碰撞避障、`Lock` 排除邏輯、畫布級 `Line Jump` 幾何與物件對齊吸附計算。
  2. **領域契約與狀態機測試（Domain Tests）**：驗證 Store 切片、Page 關閉隱藏 vs 確認刪除、Zundo 原子交易與歷史隔離、`.neuro.json` 與 Asset Store 匯出/匯入 round-trip、`Logical Group` 切換與 `Frame` 收納/Fold 狀態。
  3. **元件與整合測試（Vitest）**：驗證快速選單（Style / 字級 / 6 向對齊 / Z-Order / Lock / Group / Alignment）、工具列 `Shape` Hover 子選單與無 `+` 按鈕、快捷鍵 `C` 輪詢切換、`R` / `C` 工具模式下的右鍵 Context Menu、`MindMap` 工具快捷鍵與 Hover 子選單、Page 管理清單互動。
  4. **真實瀏覽器端對端測試（Headless Chrome CDP E2E）**：驗證右鍵拖移、左鍵完整框選、物件（含 `Diagram` 與巢狀 `Frame`）拖入 `Frame` 不消失與遞迴 Fold 行為、`Text` 與 `MindMap` 容器四邊 `+` 連結點位置與拉線/快速生成、`MindMap` 標題圖示顯示、圖片拖入匯入、MindMap Floating 拖曳歸隊、`Continuous` 自動平衡、對齊參考線與絕對頂層選單可視性，確保 Console 零錯誤。

---

## Out of Scope

- **Phase 2 所有項目**（AI 畫布工具、內建 AI 對話、AI 繪圖與圖片、MCP、圖片轉可編輯圖形、多圖層 `Layer` 面板、互動式多媒體播放器物件、Supabase 雲端嵌入分享、Tauri 2.0 桌面端封裝及 `.neuro.zip` 影音封裝）皆不納入 Phase 1 實作與驗收範疇。

---

## Further Notes

- 相關領域詞彙定義請參見 [`GLOSSARY.md`](file:///Users/wsmao/Personal_Projects/100%20Apps%20Challenge/apps/003-Creative-Neuro/GLOSSARY.md)，重大架構取捨請參見 `docs/adr/0001 ~ 0006`。
- 檢閱無誤後，可依此份 `PRD.md` 為 Phase 1 各功能分類建立對應 GitHub Spec / Tracking Issues（透過 `/to-spec` 與 `/to-tickets`）。
