# Creative-Neuro (003)

整合無限白板、流程圖、心智圖與自由繪圖發想的視覺化思考工作區。

## Language

介面文字有 English 與繁體中文兩種（#189，ADR-0009），預設跟隨瀏覽器語言，可在設定切換；術語定義維持中文，以「介面：」標出英文介面上的用語。

### 工作區與場景圖 (Workspace & Scene Graph)

**Scene Graph**:
採用 `Project → Board → Page → Canvas → Canvas Object` 的正規化扁平資料結構，作為無限畫布與內嵌圖表的唯一真實資料來源（Single Source of Truth）。

**Project**:
最上層的工作區單位（存在本機或雲端，見 `Project Location`），包含多個 Board、Page、Canvas Object、Connector 與媒體 Asset，並擁有各自隔離的 Undo/Redo 歷史紀錄。

**Project Location**:
`Project` 正本存放的位置（ADR-0007、ADR-0010）。`Draft`：只存在瀏覽器 IndexedDB、尚未存成檔案（新專案、Seed 專案與匯入的 `.neuro.json` 皆由此開始）；`File`：本機 `.neuro.json`，此時檔案是正本、IndexedDB 只是快取；`Cloud`：使用者帳號下的雲端專案，雲端是正本、IndexedDB 是可離線編輯的快取，只能由使用者「上傳到雲端」或直接建立而來；專案名稱就是檔名去掉 `.neuro.json`（#173），App 內不能改名，要改就在磁碟上重新命名檔案。只有 `Draft` 可在 App 內改名。位置不屬於文件內容：Undo／Redo 不會改變它，匯出的 `.neuro.json` 也不包含它。
_Avoid_: Save Path、Storage Mode

**Draft**:
`Project Location` 為 `Draft` 的專案，只存在 IndexedDB，尚未選擇儲存位置。任何分頁開啟中的草稿不倒數、不刪除；關閉後（未存成檔案、未主動刪除）7 天，於啟動時自動刪除（連同其 Asset）。倒數從「最後使用」（任何會存檔的操作）與「最後開啟」兩者較晚者起算；開啟期間每 10 分鐘與關閉時記錄一次，關閉事件沒記到時最多誤差 10 分鐘。草稿區首次啟用前已存在的草稿，從啟用當下起算 7 天。介面：Drafts（區塊）、"Deletes in N days"（倒數）。
_Avoid_: Untitled、Temp Project

**Open Elsewhere**:
`Project` 也在另一個瀏覽器分頁開啟中（以共享 Web Lock 偵測）。每個分頁以網址 `?project=<id>` 對應一個專案；同一專案可在多個分頁同時開啟與編輯，切到某個分頁時，若其他分頁存過就重新載入最新內容（見 ADR-0008）。過期草稿清除會略過開啟中的專案，刪除開啟中的專案前會先確認。
_Avoid_: Locked（易與物件的 `Lock` 混淆；也不再表示被鎖住）

**Home 資料夾**:
使用者指定的一個本機資料夾（設定 → Home 資料夾）。Workspace 的 Home 區列出它第一層的 `.neuro.json`，每次開啟都從磁碟重新讀取；⌘S 另存新檔時檔案選擇器預設開在這裡。資料夾的授權在重新開啟瀏覽器後可能需要「重新連接 Home」。介面：Home folder、Reconnect Home。
_Avoid_: Workspace 資料夾、Root

**最近開啟**:
這台瀏覽器最近開啟過的 10 個專案（草稿與本機檔案都算），所有分頁共用，最新的在前。本機檔案項目點擊時從檔案重新開啟；檔案被移走或刪除時標示「找不到檔案」並可移除。介面：Recent、"File not found"、Remove from Recent。
_Avoid_: History、最近使用

**衝突副本**:
同步雲端專案時，若雲端版本在本機上次同步後已被改過（其他裝置或外部 AI），本機版本另存成的新雲端專案（名稱加上時間）。兩邊的修改都保留，由使用者自行整合。介面：Conflict copy。
_Avoid_: Merge、覆蓋

**同步狀態**:
雲端專案目前的同步情形：已同步、同步中、離線、尚未同步的修改。
_Avoid_: Save status（`File` 專案的存檔狀態是另一回事）

**AI 額度**:
每位使用者每日可使用的免費 AI 回應次數；一次回應不論內部呼叫幾次模型都算一次，語音轉文字也算一次（ADR-0012）。用完時提示「今天的額度已用完」。介面：Daily AI quota。
_Avoid_: Credits、Tokens（token 是模型的計量單位，與額度無關）

**全站上限**:
整個服務每日 AI 用量的總上限，達到時所有人暫停使用 AI，提示「服務忙碌」，與 `AI 額度` 用完是不同的情況。
_Avoid_: Rate limit（頻率限制是另一回事）

**開發者角色**:
標記在帳號上、只有服務提供者能設定的角色；享有不受 `AI 額度` 限制（仍受 `全站上限`）、開發者工具面板、只對開發者開放的功能與切換模型（ADR-0012）。
_Avoid_: Admin、Debug mode

**Project Listing**:
列出專案時用的輕量資料（名稱、修改時間、頁數、位置、檔名），存在 IndexedDB 的 `summaries` 表，讓列表不必讀出專案內容。程式中型別名為 `ProjectSummary`，與 MindMap 的 `Summary` 無關。

**Interface Language**:
介面顯示的語言：English 或繁體中文（ADR-0009）。預設「與瀏覽器相同」，可在設定 → 語言指定，記在這個瀏覽器。只影響介面與 App 新建物件的預設文字，不改變使用者內容。程式中為 `Language`（`'en' | 'zh-TW'`）與 `LanguagePreference`（另含 `'system'`）。
_Avoid_: Locale（範圍更大，含日期與數字格式）

**Project Repository**:
專案整份讀寫（`load`／`save`／`list`／`delete`）的儲存層介面。目前只有 IndexedDB 實作；本機檔案與未來的雲端後端以同一介面接入，Store 不直接操作 Dexie 資料表。

**Page**:
隸屬於 Project Board 內的獨立無限畫布；關閉 Page 分頁僅將其從分頁列隱藏（可從 Pages 管理清單重新開啟），刪除 Page 才會永久移除。
_Avoid_: Sheet, Tab

### 畫布物件與關聯 (Canvas Objects & Relationships)

**Canvas Object**:
放置於 Page 或 Diagram 內的任何視覺元素（Shape、Line、Text、Image、Freehand、Frame 或 Diagram），由內容、Style、Lock 狀態與 Z-Order 構成。
_Avoid_: CanvasItem, Widget, Element

**Style**:
Canvas Object、Logical Group 或 Connector 的視覺外觀屬性，包含背景色、文字顏色、線條顏色、線條粗度、文字排版（字級大小、水平對齊左／中／右與垂直對齊上／中／下）、透明度、邊框與內距。

**Connector**:
連接兩個 Canvas Object 的關係線段，支援 Straight（直線）、Smoothstep（直角折線）與 Bezier（貝茲曲線）三種幾何路徑。
_Avoid_: Link, Wire, Arrow

**Node Clipboard**:
`⌘C` / `⌘X` / `⌘V` / `⌘D` 與右鍵選單 Copy / Cut / Paste / Duplicate 所使用的節點複製貼上機制，經系統剪貼簿（`navigator.clipboard`）以多格式傳遞：`text/plain` 為人類可讀的節點文字（多個節點以換行分隔，貼到外部程式或輸入框不會出現 JSON）、節點資料為帶有版本標記（`creative-neuro/nodes`）的自訂格式 `web application/x-creative-neuro-nodes+json`（瀏覽器不支援自訂格式時改以 `text/html` 的 `data-creative-neuro-nodes` 屬性承載）；讀取時優先取自訂格式，其次 `text/html`，再其次相容舊版「JSON 放在 `text/plain`」，皆無則視為外部內容（見 **External Paste**；系統剪貼簿拒絕讀取時才退回 App 內的最近一次複製）。選中 `Shape`／`Text` 時貼上節點資料會貼成新節點，不改動該 `Shape` 的文字。貼上目標以滑鼠所在的可編輯 `MindMap`／`Diagram` 區域優先（`MindMap` 內沒選節點時貼成 `Floating Node`），其次內部選取，最後才是 `Page`。`MindMap` 貼到 `Page` 時保留排版後的相對位置，`Branch` 轉成的 `Connector` 依父節點排列方向記錄出口邊；`Page` 的 `Image` 與 `MindMap` 的 `Image` 可互貼。複製 `Frame` 時其後代一併帶上，`Connector` 只在兩端都被複製時才帶上；貼在滑鼠位置（滑鼠不在畫布上則貼在目前視窗中心），落在展開 `Frame` 內即成為其子物件；`Page` 與 `Diagram`（`Editing` 與 `Focus`）可互貼，僅貼雙方都支援的類型並提示被略過者；`MindMap` 複製一律含所有子孫，貼上時有選中節點則成為其子節點，否則為 `Floating Node`。一次貼上或剪下為單一 Undo 步驟，文字編輯中不攔截。
_Avoid_: Page Clipboard（整頁複製貼上走另一個標記 `creative-neuro/page`，與本機制互不辨識）

**External Paste**:
`⌘V` 貼上來自 App 外部（其他程式、螢幕截圖、網頁）的剪貼簿內容，沿用 `Node Clipboard` 的貼上目標與位置規則（滑鼠位置、滑鼠所在可編輯 `MindMap`／`Diagram` 優先、落在展開 `Frame` 內成為其子物件、`MindMap` 內成為選中節點的子節點或 `Floating Node`），一次貼上為單一 Undo 步驟。優先順序：App 自己的節點資料 > `image/*` 項目 > 純文字（從網頁複製圖片時剪貼簿同時帶有圖片與 `text/html`，故有圖片時一律取圖片）。圖片經既有圖片匯入存入 IndexedDB `Asset`，成為 `Image` 節點，等比縮小至最寬 400px（原圖與原始尺寸保留）；純文字成為 `Text` 節點，保留換行，寬度最多 320px，更長或多行的文字在此寬度內換行並增加高度；全空白文字不貼上。在 `Page` 與 `Diagram`（`Editing` 與 `Focus`）內恰好選中一個未鎖定的 `Shape`／`Text`（且不在行內編輯）時，外部純文字改為「取代」該節點的文字（節點數不變、位置與大小不變，一次 Undo 還原舊文字）；未選中、選中兩個以上或選中其他類型時仍貼成新的 `Text` 節點。外部圖片與 App 自己的節點資料不受影響（仍貼成新節點）。文字編輯中（輸入框、`CodeMirror`、行內編輯）不攔截 `⌘V`。

**Floating Action Bar**:
選取單一或多個 Canvas Object 或 Connector 時，浮現於選取目標上方的情境式快捷工具列（依選取對象分為節點用與連線用，同時多選時會堆疊顯示），提供樣式 `Style`、形狀／路徑幾何、箭頭方向、`Lock`、群組、`Z-Order`、對齊與刪除等即時操作。

**Line Jump**:
畫布層級（Page 或 Diagram）的顯示選項，開啟後會在相交的 Connector 處繪製半圓跳線弧線，獨立於線條幾何類型之外。

**Z-Order**:
Canvas Object 在 Page 或 Diagram 內的前後疊放順序（`zIndex`），決定重疊時的遮罩顯示。
_Avoid_: Layer（保留給 Phase 2 的多圖層面板系統）

**Rotation**:
Canvas Object 在畫布上的旋轉角度屬性（計畫於 Phase 2 實作），不同於 Diagram 或 Frame 的排版流向（Orientation）。

**Floating Action Bar**:
選取單一或多個 Canvas Object 或 Connector 時，浮現於選取目標上方的情境式快捷工具列（依選取對象分為節點用與連線用，同時多選時會堆疊顯示），提供樣式 `Style`、形狀／路徑幾何、箭頭方向、`Lock`、群組、`Z-Order`、對齊與刪除等即時操作。

### 群組、容器與排版 (Grouping, Containers & Layout)

**Lock**:
Canvas Object 上的布林屬性；設為 `true` 時完全鎖定物件，禁止使用者拖曳移動，且在執行 Auto Layout 時跳過不予重排。
_Avoid_: Fixed, Pin

**Logical Group**:
透過 `⌘G` 建立的扁平邏輯關聯（共用 `groupId`），點擊任一成員即全選、一起移動並統一設定樣式，支援群組外框與背景色 Style，不可收合（Fold）。
_Avoid_: GroupNode, Cluster

**Frame**:
在 Page 上規劃獨立區域的視覺容器（預設具備與 Page 區隔的背景色），支援收納各類 Canvas Object（包含 Diagram 與巢狀 Frame，並禁止循環巢狀）；移動時內部物件相對位置不變隨同移動，拉大範圍可自動收納被包圍的 Canvas Object，並支援收合（Fold）成標題列（遞迴隱藏所有子孫物件並保留內層 Frame 各自的收合狀態）。在 `Diagram` 內可有自己的 `Frame Layout`（排版方向）。Mermaid 文字中對應 `Subgraph`（Frame ↔ Subgraph），Mermaid ID 縮寫為 `sg`。
_Avoid_: Group, BoxContainer

**Subgraph**:
Mermaid 語法中的分區用語（`subgraph`），在 Creative-Neuro 對應 `Frame`（Frame ↔ Subgraph）；僅在談及 Mermaid 文字時使用此詞，畫布上一律稱 `Frame`。新建 Frame 的 Mermaid ID 以 `sg_<n>` 命名（舊稱縮寫 `frm_<n>` 的既有 ID 維持不變）。
_Avoid_: 將畫布上的容器稱為 Subgraph

**Frame Layout**:
`Diagram` 內單一 `Frame` 自己的排版方向選項（繼承 Inherit／TB／LR／BT／RL，存於 `Frame.data.direction`，未設定即繼承 `Diagram` 的方向）。`Auto Layout` 依此方向排列 `Frame` 內的子物件，外層則把整個 `Frame` 視為一個區塊；匯出 Mermaid 時寫成 `subgraph` 內的 `direction`。Mermaid 官方渲染器在 `subgraph` 內節點與外部有連線時會忽略該 `direction`，畫布不受此限。
_Avoid_: Frame Orientation（Orientation 專指 `Diagram` 整體排版流向）

**Embedded Diagram**:
放置於 `Page` 或另一個 `Diagram` 內的 `Diagram`（原稱「巢狀 Diagram」），有自己的 `DiagramDocument`，可獨立進入 `Focus`；屬 Mermaid 範圍外物件。
_Avoid_: Nested Diagram, Sub-Diagram

**Auto Layout**:
作用於容器層級的自動排版機制，自動調整未鎖定 Canvas Object 的位置與 Connector 走線；`Page` 與 `Diagram` 皆同時支援 One-shot 與 `Continuous` 持續自動平衡模式，並共用同一個 `Auto Layout` 控制（按鈕 + Pop-out Menu）與同一組設定。`Page` 上舊稱 `Auto-ELK` 一律改稱 `Auto Layout`。
_Avoid_: Auto-ELK

**Page Auto Layout**:
`Page` 自己的 `Auto Layout` 設定與行為，與 `Diagram` 的 `DiagramDocument` 欄位對等且持久保存於 `Page`：`layoutDirection`（`TB` / `LR` / `BT` / `RL`）、`continuousLayout`、`floatingLayout`（`leave` / `gather`）、`connectorRouting`（Step / Curve / Line）、`layoutSpacing`（compact / normal / spacious）與 `lineJump`；缺欄位的舊資料視為預設（`TB`、關、`leave`、`smoothstep`、`normal`、開）。作用範圍只含 `Page` 自己的物件，不影響 `Diagram` 內部。

**Continuous**:
`Auto Layout` 的持續模式旗標（`Page.continuousLayout` / `DiagramDocument.continuousLayout`）。開啟時，容器內新增／刪除物件、新增／刪除／重接 `Connector` 與貼上後自動重新排版，且與觸發它的操作合併為單一 Undo 步驟；`MindMap` 內容貼到 `Continuous` 為開啟的 `Page` 時以 `Page` 的方向與 `Auto Layout` 為準，否則復刻 `MindMap` 的原排版。

### 圖表與心智圖 (Diagrams & MindMap)

**Diagram**:
Page 上的獨立作用域容器，比照 `MindMap` 採 Light / Dark 自適應透明表面與獨立 Viewport 縮放／捲動，支援 `Reading` / `Editing`（Page 上共用左側工具列就地編輯）/ `Focus` 三態操作。內部承載與 Page 一致的 `Canvas Object` 與 `Connector` 工具組，定義獨立的 ELK `Auto Layout`（One-shot 或 `Continuous`）邊界，並提供可 Toggle 的 `Mermaid` 面板進行匯入、匯出與非破壞性雙向同步。
_Avoid_: SubCanvas, MermaidBox

**Interaction Scope**:
鍵盤與指標互動所作用的範圍：`Page`，或某個 `Diagram`（`Editing` 或 `Focus`）。`Page` 與 `Diagram` 共用同一個互動層（行為以 `Page` 為準，透過 `InteractionPolicy` 可覆寫），按鍵只會修改當前作用域的物件，絕不會因內部物件被選中而在 `Page` 新增物件；`MindMap` 保有自己的互動層。
_Avoid_: Context, Mode（`Mode` 指 `Reading` / `Editing` / `Focus` 三態）

**Last-Used Tool**:
最後一次建立的物件類型（含 `Shape` 圖形、`Diagram` 種類）。`Page` 與所有 `Diagram` 作用域共用同一份，僅本次工作階段有效、不寫入 `.neuro.json`；雙擊空白處會在當前作用域生成該類型的物件。
_Avoid_: Recent Tool, Tool Memory

**MindMap**:
工具列中的獨立畫布物件，支援 Reading / Direct Editing / Focus 三態操作、獨立外框尺寸調整與內容縮放/捲動，以及多中心節點（含 `Main` 與 `Floating Node`）、多類型節點（含巢狀 `MindMap` 與 `Diagram`）、`Branch`、5 種可繼承 Layout、多層級 Theme、`Summary`、`Boundary` 與 Focus Mode Mermaid 匯入/非破壞性同步。

**Branch**:
MindMap 中表示 Parent 與 Child 階層關係的單向連接線，受節點 Layout 方向與 Auto Layout 規則控制，與可自由連接任意物件的 `Connector` 區分。

**Floating Node**:
在 MindMap 空白處雙擊左鍵建立、不隸屬於任何 Parent Node 的獨立節點，本身即作為一個中心節點（Root Node）可向下發展樹狀結構。

**Floating Object (Diagram)**:
`Diagram` 內沒有任何 `Connector` 相連的物件（含連線被刪除後的孤立物件；一旦被連線即不再是 Floating）。由 `DiagramDocument.floatingLayout` 決定 Auto Layout 的處理方式：`leave`（不排列，視為固定障礙物；介面：Leave）或 `gather`（集中，排版後整齊排進空位；介面：Gather）。與 MindMap 的 `Floating Node`（可獨立發展樹狀結構的中心節點）無關。

**Main**:
在擁有多個中心節點的 MindMap 中，由使用者透過右鍵選單指定的「正中心」節點（預設為建立 MindMap 時的第一個中心節點），可透過「回到正中心」功能快速定位並選中。

**Summary**:
MindMap 中以大括號框選鄰近同層 Sibling Nodes（含其所有後代，隨收合/展開自適應）的彙總結構，可附掛或拖入共同的 `Summary Node`（作為中心節點繼續向下展開）。

**Boundary**:
MindMap 中的獨立方框物件，比照 `Summary` 框選同層節點與後代並隨收合/移動自適應調整範圍；預設為虛線外框與透明背景，支援雙擊外框添加說明標題與透過 `Connector` 連接。

**Mermaid**:
用於 `Diagram`（以及 `MindMap` Focus Mode）的文字結構化繪圖語言，僅負責定義物件內容與關係，不負責像素座標、方向（Orientation 除外）或細部 `Style`。在 `Diagram` 中僅對應 `Shape`、`Text`（匯出 fallback 為矩形節點）、`Frame`（`subgraph`）與 `Connector`；`Image`、`Freehand`、`Line` 與巢狀 `Diagram` / `MindMap` 屬於範圍外物件，匯出時捨棄、即時同步時非破壞性保留。

**ELK**:
自動階層式排版引擎，負責計算 Page 或 Diagram 內未鎖定元素的座標與連線佈局。

**Reconciliation**:
Node ID 對帳程序，將 Mermaid 語法變更同步至 Scene Graph，同時保留既有節點座標與 `Lock` 狀態。

**Mermaid ID**:
物件在 Mermaid 文字中的識別碼，與畫布物件 `id` 分開儲存（`data.mermaidId`）。新建物件取「類型縮寫 + 流水號」短 ID（如 `rec_1`）；流水號依 `Diagram` 與類型各自計數、只增不減、建立後不變。匯入的 Mermaid 與既有 `Diagram` 沒有此欄位時沿用原 ID。_Avoid_: Node ID（易與畫布物件 `id` 混淆）
