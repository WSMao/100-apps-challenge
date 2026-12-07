# 0006. Diagram 重新設計：獨立 DiagramDocument、三態互動與嚴格 Mermaid 作用域

Status: accepted

取代早期的暗色靜態預覽卡片與 `customData.subNodes` 模型，將 `Diagram` 升級為與 `MindMap` 對齊的一等公民容器物件：

1. **獨立 `DiagramDocument` 與三態互動**：
   - **獨立 `DiagramDocument` 與三態互動**：
     - `Diagram` 擁有獨立隔離的 `DiagramDocument`（`nodes`、`edges`、`viewport`、`mode`、`diagramOrientation`、`continuousLayout`、`lineJumpsEnabled`、`connectorRouting`、`layoutSpacing`、`mermaidPanelOpen`、`pureMermaidMode`、`mermaidType`），與外層 `Page` 完全隔離（Page Auto Layout 不影響內部，拖動 Diagram 外框時內部相對位置不變）。
     - 在 Page 上採用 Light / Dark 自適應透明表面（Hover / 選取顯示外框，支援自訂 `Style`）與 4 邊 `+` `ConnectorHandles`，並提供 `Reading` / `Editing`（Page Direct Editing，作用中時直接共用 Page 左側工具列）/ `Focus`（左側完整工具列）三態；**Mermaid 編輯面板無論在 Page Direct Editing 或 Focus Mode 皆展開於畫布右側**。
     - 新建 `Diagram` 預設為 `Editing Mode`、`mermaidPanelOpen: false`、`pureMermaidMode: false`、`mermaidType: 'flowchart'`、`continuousLayout: false`、方向 `TB`（不保留早期設計階段舊格式相容）。

2. **嚴格 Mermaid 作用域與 `Frame` 作為 `subgraph`**：
   - **納入 Mermaid 範圍**：`Shape`、`Text`（匯出時 fallback 為標準矩形節點語法 `id["文字"]`）、`Frame`（對應 `subgraph` 與 `direction`）與 `Connector`。選擇 `Frame` 而非巢狀 `Diagram` 作為 `subgraph`，是因為 `Frame` 與父畫布共用座標系，才能支援常見的跨 `subgraph` 連線（`a1 --> b1`）與 ELK 分區 `direction`；巢狀 `Diagram` 則保留給完全獨立的子圖表。
   - **排除於 Mermaid 範圍外**：`Image`、`Freehand`、`Line` 與巢狀 `Diagram` / `MindMap`。匯出 Mermaid 時直接捨棄，開啟雙向同步時透過 `Reconciliation` 非破壞性保留（連同既有節點的座標、`Style` 與 `Lock`）。
   - **Mermaid 面板工具列與 Pop-out Menu**：
     - 右側 Mermaid 面板提供精簡 icon 操作（`Open` 匯入、`Save` 覆寫或另存、`Save As` 另存新檔、`→` 同步至 Canvas、`←` 同步至 Mermaid、`Sync` 雙向同步開關）。
     - `Mermaid` Toggle 按鈕旁提供 **Mermaid Pop-out Menu**：含 `Mermaid Type` 下拉選單（預設 `Flowchart`，支援完整畫布與 ELK；`Sequence` / `State` / `Class` 預留擴充，非 Flowchart 時可編輯語法與預覽）與 **`純 Mermaid 模式`（Pure Mermaid Mode）** Checkbox。開啟純 Mermaid 模式時限制工具列僅能使用該 Mermaid 類型支援的工具；切換開啟前先檢查畫布上是否存在範圍外物件，若有則警告並高亮顯示將移除的物件，經使用者確認後才移除並切換。

3. **Auto Layout 視覺回饋與 Pop-out Menu**：
   - 點擊 `Auto Layout` 觸發 ELK 單次排版時按鈕亮色 `1s`（`1000ms`）；若 `Continuous` 為 `true` 則維持觸發亮色並在結構變更時自動重排。
   - 緊鄰 `Auto` 按鈕提供 **Auto Layout Pop-out Menu**，整合 `Line Jump`（跳線）、`Connector Routing`（連接線類型）、`Spacing`、`Continuous` Checkbox 與 `Layout Direction`（`TB` / `LR` / `BT` / `RL`）。

4. **互動作用域（Interaction Scope）：`Page` 與 `Diagram`（`Editing`／`Focus`）共用同一互動層**：
   - **問題**：`Page`（`Canvas.tsx` + `ShortcutsHandler.tsx`）與 `Diagram`（`DiagramViewportCanvas.tsx`）曾各自實作互動，導致 `Diagram` 內部物件缺少 Handles／Resize／鍵盤操作／`Floating Action Bar`，且鍵盤事件（例如 `Enter`）會誤在 `Page` 新增物件。
   - **決策**：把與容器無關的互動抽成「**作用域 + 行為策略**」兩個概念，放在 Layer 2 零 DOM 的 `src/engine/interaction/`：
     - `InteractionScope`：描述「現在在哪裡操作」——`Page`，或某個 `Diagram` 路徑（`Editing` 或 `Focus`）及其物件、`Connector`、選取與工具狀態。
     - `InteractionPolicy`：描述「適用哪些行為」，以 `Page` 行為為基準預設（`Tab`／`Enter`／直接輸入／`Space`／方向鍵／`⌘G`／`Delete`／單鍵選工具、`Enter` ×2 對 `Diagram` 進入 `Focus`），可覆寫（`Diagram` 僅追加 Pure Mermaid Mode 的工具限制）。
     - `resolveInteractionKey(scope, policy, event)` 回傳與容器無關的 `InteractionCommand`。**只有「解析」是共用的；「執行」目前有兩個獨立的執行器，且刻意不合併**：
       - `ShortcutsHandler.tsx`（`handleGlobalKeyDown`）是**唯一的鍵盤入口**：負責 `Escape`、編輯中守門、Undo／Redo、`MindMap` 內部選取的路由，並在 `Page` 作用域呼叫 `executePageCommand`（寫入 Page 的 store 資料）。同一個檔案仍保留 `Page` 上 `MindMap` 的 `Enter` 雙擊（`lastMindMapFrameEnter`）與 `MindMap` 工具快捷鍵（`V/R/T/C/I/D/M` 轉送 `dispatchMindMapTool`），這兩段行為與 `5a93abc` 逐行等價、未被共用層改動。
       - `diagramInteractionScope.ts`（`handleDiagramScopeKeyDown` → `executeDiagramCommand`）是 `Diagram` 作用域的執行器：由 `ShortcutsHandler` 在「`Diagram` 內部有選取／行內編輯」或「`Diagram` 處於 `Focus`」時呼叫，只寫入該 `Diagram` 文件。
       - 已知的重複（非設計目標，日後合併前須同步修改）：兩個執行器各自實作 `spawn-*`／`nudge`／`delete`／`cycle-connector`；`Diagram` 內 `MindMap` 的 `Enter` 雙擊另有 `lastDiagramMindMapEnter` 狀態（與 `Page` 的 `lastMindMapFrameEnter` 各自計時）。
       - 兩者都只修改自己作用域的資料；`Page` 執行器不會被 `Diagram` 作用域的按鍵呼叫。
   - **作用域規則**：選中 `Diagram` 內部物件、或 `Diagram` 處於 `Focus` 時，按鍵一律由該 `Diagram` 作用域處理，**不會**在 `Page` 新增或修改物件（即使外層 `Diagram` 仍被 `Page` 選中）；`Page` 選中 `Diagram` 並**連按兩次** `Enter` 進入 `Focus`（取代早期的單次 `Enter`）；`Reading` 模式的 `Diagram` 作用域為唯讀。
   - **外觀與預設一致**：新物件一律經 `resolveNewNodeDefaults` 與 `buildToolCreationPayload`／`buildLastCreatedTypePayload`（`Page` 的 `addNode` 與 `Diagram` 的 `buildDiagramInnerNode` 共用），`Shape` 圖形使用同一個 `buildShapeGeometry`，因此 `Diagram` 內生成的 `Shape`、`Text`、`Image`、`Line`、`Frame`、`Diagram`、`MindMap` 與 `Page` 上完全一致；`Floating Action Bar` 以 `NodeBarScope`／`EdgeBarScope` 綁定作用域，`Page` 與 `Diagram` 使用同一組元件。
   - **`Diagram` 內 `Frame` 收納**：`Diagram` 內物件拖放進 `Frame` 與 `Page` 同規則（以中心點選最深層 `Frame`、`parentId` + `Frame` 相對座標、`Z-Order` 提升至 `Frame` 之上、禁止拖入自身子孫造成循環、`Frame` 自動擴張；拖出則釋出並還原絕對座標），由 `moveDiagramInnerNodes` 呼叫與 `Page` 共用的 `applyFrameDropContainment`。文件中 `Frame` 子物件儲存**相對座標**（與 ELK／Mermaid `subgraph` 一致）；繪製、命中測試、吸附與框選一律使用 `withAbsolutePositions` 取得的絕對座標。移動 `Frame` 時子物件隨之移動；刪除 `Frame`（不含內容）時子物件轉為絕對座標保留。縮放 `Frame` 外框時的收納／釋出（`resizeDiagramFrame` → `captureNodesInFrameBounds`）與 `Frame` 收合（`toggleDiagramFrameFold` → `toggleFrameFold`：遞迴隱藏、保留內層 `Frame` 收合狀態、相連 `Connector` 隨之隱藏）也與 `Page` 共用 `utils/frameContainment.ts` 的同一份純函式（`Page` 的 `captureNodesInFrame`／`toggleFrameCollapse` 改呼叫它們，行為不變）。
   - **`MindMap` 邊界**：`MindMap` 既有互動層（`activeMindMapSelection`、`handleActiveMindMapKeyDown`、`MindMapInnerItems`）不遷移、行為不變；建立於 `Diagram` 內的 `MindMap` 直接使用 `MindMap` 自己的互動層（`resolveMindMapByPath` 僅新增「先穿過 `Diagram` 文件再進入 `MindMap`」的路徑解析）。日後 `MindMap` 可替其作用域掛上自己的 `InteractionPolicy` 而不必改動解析器。
     - `Diagram` 內 `MindMap` 改名走 `setMindMapTitle`（依父層是 `Diagram` 或 `MindMap` 分派）；其 Focus 全螢幕層級高於 `Diagram` Focus（`resolveMindMapFocusZIndex`），否則會被 `Diagram` Focus 遮住而看似無法進入 Focus。
   - **路徑式 `Focus`**：`Focus` 以路徑 `focusedDiagramPath`（`[頂層 Diagram, ...巢狀 Diagram]`）指定；`focusedDiagramId` 保留為路徑第一段（舊程式碼相容），由 `resolveFocusedDiagramPath` 一致化。`Diagram` 內的 `Diagram` 可連按兩次 `Enter`（或點 Focus 按鈕）進入自己的 `Focus`，Focus 標題列以麵包屑顯示祖先並可點擊返回該層；巢狀 `Esc` ×2 只退出一層。`MindMap` 在 `Diagram` `Focus` 內的 z-index 修正（`resolveMindMapFocusZIndex`）維持不變。
   - **`Enter` ×2 進入、`Esc` ×2 退出**：判定與時間窗直接沿用 `MindMap`（`engine/interaction/focusDoublePress.ts` 的 `handleFocusMindMapKeyDown` 與 600ms，`MindMapFocusModal` 改由此處匯出，行為不變）。第三個與 `Diagram` `Focus` 相關的模組 `components/diagram/diagramFocusNavigation.ts` 負責 `Esc` 序列：先取消其他狀態（連接／工具模式、群組內編輯、行內文字／`Connector` 標籤編輯，皆不計入連按），否則計入連按並在第二次於當前層級退出；`ShortcutsHandler`（無 Focus 視窗時）與 `DiagramDocumentFocusWorkspace`（有視窗時）呼叫同一函式，舊版 `FocusDiagramModal` 的立即關閉 `Esc` 監聽在 `DiagramDocument` Focus 時停用。
   - **其餘與 `Page` 對齊的行為**：`Image` `Caption` 使用與 `Page` 相同的 `ImageCaption` 元件（行內編輯、`Floating Action Bar` 樣式），Page 匯出 SVG／PNG 時遞迴輸出 `Diagram` 文件內容（含 `Caption`）；多選整體外框與 `Logical Group` 外框共用 `engine/interaction/selectionBounds.ts`（`Page` 的 `computeSelectionBounds` 搬至此處並由 `Canvas.tsx` 轉匯出），群組 Hover 預覽、組內編輯（`ActiveDiagramSelection.editingGroupId`）與群組樣式（`DiagramDocument.groupStyles`、`setDiagramGroupStyle`）寫入該 `Diagram` 文件；連接時預覽以 `engine/interaction/connectPreview.ts` 用與最終 `Connector` 相同的路由幾何繪製；「最後使用的工具」維持 store 單一份 `lastCreatedNodeType`／`lastCreatedShapeType`／`lastCreatedDiagramKind`，`Page` 的 `addNode` 與 `Diagram` 的 `addDiagramInnerNode` 以同一個 `resolveLastUsedToolPatch` 更新，僅工作階段有效、不序列化。


## Mermaid ID alias（PR #88 review 第三輪）

- 畫布物件 `id` 不變；Mermaid 文字使用獨立欄位 `data.mermaidId`（缺省時退回物件 `id`，因此既有 `Diagram` 與匯入的 Mermaid 完全不改寫）。序列化、解析對帳與連線端點一律經 `getMermaidId` 轉換。
- 新建物件（`addDiagramInnerNode`／`addDiagramConnectedNode`）取「類型縮寫 + 流水號」：`rec`／`rnd`／`cir`／`dia`／`cyl`／`dbs`／`pil`／`std`／`sub`／`nte`／`hex`（依 `shapeType`）、`txt`（Text）、`sg`（Frame／subgraph；#95 起，原為 `frm`，既有 `frm_N` 的 `data.mermaidId` 原樣保留不改寫，新舊並存無衝突，因為計數器依縮寫分開）。計數器 `DiagramDocument.mermaidIdCounters` 依 `Diagram` 與縮寫各自計數、只增不減（刪除後不重用）、分配後不變（改名、排序、改形狀都不影響）；分配時略過與既有 Mermaid ID 撞名的流水號。
- 對帳以 Mermaid ID 比對既有物件，因此手改 Mermaid 文字仍保留座標、`Style` 與 `Lock`；文字中新出現的 ID 維持原樣建立（不自動改成短 ID）。
- Mermaid 面板寬度存於 `DiagramDocument.mermaidPanelWidth`（240–720px，預設 280／Focus 440）。面板與其編輯器標記 `data-wheel-region`，`Canvas` 的滾輪仲裁（ADR-0005）視其為巢狀手勢區域而不攔截，編輯器不換行並以 `overscroll-behavior: contain` 讓側滾輪水平捲動。

## Floating layout policy

`Floating Object (Diagram)`＝`Diagram` 內未被任何 `Connector` 相連、未 `Lock`、位於根層且非 `Frame` 的物件（連線被刪除即成為 Floating，重新連線即不再是）。`DiagramDocument.floatingLayout: 'leave' | 'gather'`，預設 `'leave'`；缺少此欄位的既有文件由 `createDefaultDiagramDocument` 與 `applyDiagramElkLayout` 一律視為 `'leave'`，不需資料遷移。

- **`leave`（不排列）**：Floating 不進入 ELK，沿用 `Lock` 的固定障礙物處理（排版區塊沿流向位移以避開），因此既不被排動也不被有連線的圖壓到。
- **`gather`（集中）**：先完成有連線物件的 ELK 排版，再把 Floating 依位置排序、以 `⌈√n⌉` 欄的整齊格狀區塊，放在「所有非 Floating 物件（已排版、`Lock`、`Frame` 含子物件的絕對範圍）外包框」沿流向交叉軸的外側空位，保證不重疊。
- 套用於**每一次** Auto Layout，包含 `Continuous` 的自動重排（`Continuous` 也會集中，為刻意設計）；`Lock` 物件永不移動；`Frame` 與其子物件維持既有收納行為。
- Auto Layout Pop-out Menu 以 `Floating` 區塊（`不排列` / `集中`）切換；切換即以新設定重新排版（與 Direction／Spacing 一致）。Pop-out 以 body portal 呈現，避免被 `Diagram` 標題列的堆疊內容（stacking context）遮住而無法以真實點擊操作下方選項。

## Focus 視圖與浮動選單層級

- `Page` 與 `Focus` 共用同一個 `DiagramDocument.viewport`，視圖一致（與 `MindMap` 相同）：進入 `Focus` 時以畫面中心為基準等比放大（`min(Focus 寬/Page 寬, Focus 高/Page 高)`），保留 `Page` 上看到的範圍；離開時以精確反運算還原 `Page` 視圖。`Page` 畫面尺寸為外框扣除標題列與開啟中的 Mermaid 面板。
- `Focus` 視窗層級為 `z-[1000050]`；從 `Focus` 內開啟的 body portal 浮動選單（Auto Layout Pop-out）依 `variant` 使用更高層級（`focus` → `z-[1000100]`，`page` → `z-[10000]`），且外部點擊以 capture 階段監聽，不被畫布的 `stopPropagation` 吞掉。

## Focus 縮放不外溢至介面

- `Focus` 內的縮放只作用於畫布內部：畫布框為 `overflow-hidden`，且任何 `Cmd`／`Ctrl` + 滾輪（含已達縮放上下限、落在 Pinch Deadzone、游標在標題列或工具列上）一律 `preventDefault()`（ADR-0005），否則 Chrome 會整頁縮放，使左側工具列、標題列與上方工具列跟著放大。原因出在 `DiagramViewportCanvas` 僅在視口實際改變時才 `preventDefault()`；達到縮放上限後的後續事件即外溢。`Page` 與 `Focus` 行為一致。

## 選中 Connector 時的端點把手優先

- 選中 `Connector` 時，其兩端節點抑制 hover `+` 與隱形連接目標把手（`isConnectorEndpointNode`，`engine/interaction/connectorEndpoints.ts`，Page 與 `Diagram` 共用），且端點把手所在的 edge-label 圖層（`.react-flow__edgelabel-renderer`）層級高於被選取而抬升的節點，端點把手的命中優先於任何節點把手。
- 選中 `Connector` 的端點圓圈畫在節點之上（`Diagram`／`MindMap` 內為高於所有內部節點的獨立 `handles` 圖層，`Diagram` 內同樣有可拖曳端點把手），且兩端節點的縮放把手一律停用（`isConnectorEndpointNode`，Page／MindMap／Diagram 共用）。

## Frame Layout 方向（#95）

- 每個 `Frame` 可有自己的排版方向：`Frame.data.direction`（`TB`／`LR`／`BT`／`RL`），未設定＝繼承 `Diagram` 方向（既有行為，不需資料遷移）。入口為 `Floating Action Bar` 選中單一 `Frame` 時的 `Frame Layout` 按鈕（`NodeBarScope.setFrameLayoutDirection`，僅 `Diagram` 範圍提供），動作 `setDiagramFrameDirection` 設定後即重新 Auto Layout。
- 排版引擎（`calculateElkLayoutSync`）本來就由內而外、各容器分別排版：每個 `Frame` 以自己的方向排其直屬子物件（巢狀 `Frame` 亦各自獨立），算出外框尺寸後，外層 Auto Layout 把 `Frame` 當作一個區塊；跨 `Frame` 連線在外層以兩個區塊之間的連線處理，因此區塊內部與跨區連線的排版可能較鬆散。已用 `tests/engine/frameDirection.test.ts` 做原型驗證（LR 在 TB 圖內、TB 在 LR 圖內、BT／RL、巢狀、跨 Frame 連線）。
- Mermaid 匯出寫成 `subgraph` 內的 `direction`，匯入讀回；繼承則不寫、匯入時清除。**注意：Mermaid 官方渲染器在 `subgraph` 內節點與 `subgraph` 外有連線時會忽略該 `direction`（沿用外層方向）；畫布不受此限，會照 Frame 自己的方向排版。** 因此同一份 Mermaid 文字在官方渲染器與 Creative-Neuro 畫布上的排列可能不同，屬已知且接受的差異。
- 不做：標題旁的 `subgraph` 小標籤、`Embedded Diagram` 不同的標題列樣式。

## Legacy 鏡像欄位 `data.mermaidCode`／`diagramKind`／`diagramMode`（#94 評估：保留）

`createStandaloneDiagramPayload` 仍寫入 `data.mermaidCode`、`data.diagramKind`、`data.diagramMode`（`DiagramDocument` 才是唯一真實來源）。評估移除後**決定保留**，原因是仍有讀取端與已持久化資料依賴：

- 讀取端：`MermaidEditor`（`getCurrentCode`）、`MindMapInnerDiagramContent`（MindMap 內嵌舊式 Diagram 預覽）、`FocusDiagramModal` 舊式子畫布（`diagramKind === 'mindmap'`）、`DiagramNode.runDiagramNodeAutoLayout`、`exportUtils`（內嵌 Diagram 卡片的類型文字）、`nodeDefaults` 的 `isLegacyMindMapDiagram`。
- 寫入端：`diagramSlice.updateDiagramAtPath` 每次更新根層文件時把 `doc.mermaidCode` 鏡像回 `data.mermaidCode`；`graphSlice.addNode`、`buildDiagramInnerNode` 與 `nodeDefaults` 本來就會補上 `diagramKind`／`diagramMode` 預設值。因此單獨從 payload 移除只會讓 `mermaidCode` 在第一次同步前為 `undefined`（讀取端會回退成範例流程圖），並不能省下實質程式碼。
- 已存檔專案（IndexedDB／`.neuro.json`）內仍帶有這些欄位，移除需要資料遷移與版本欄位。

後續若要移除，順序是：先把上述讀取端改讀 `data.diagram`（或在舊式子畫布淘汰後刪除），再移除 `diagramSlice` 的鏡像寫入，最後才刪 payload 欄位並補遷移。這是跨多個子系統的獨立重構，不在 #94 範圍。

## Mermaid Save 寫回匯入檔（#94）

`Open` 優先使用 File System Access API（`showOpenFilePicker`）並在本次工作階段記住檔案 handle（`mermaidFileAccess.ts`，僅存記憶體，重新整理後需再 `Open`）；之後 `Save` 直接覆寫該檔（先查詢／請求 readwrite 權限，被拒絕則不寫入）。沒有 handle 時 `Save` 先嘗試 `showSaveFilePicker`（成為新的連結檔），瀏覽器不支援（Safari／Firefox）或選擇器被擋時退回原本的 `<input type=file>` 與下載行為；`Save As` 一律叫出存檔選擇器（不支援時以 `prompt` + 下載）。
