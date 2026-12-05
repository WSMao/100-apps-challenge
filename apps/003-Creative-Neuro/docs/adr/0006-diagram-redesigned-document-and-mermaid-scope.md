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
     - `InteractionPolicy`：描述「適用哪些行為」，以 `Page` 行為為基準預設（`Tab`／`Enter`／直接輸入／`Space`／方向鍵／`⌘G`／`Delete`／單鍵選工具、`Enter` 對 `Diagram` 進入 `Focus`），可覆寫（`Diagram` 僅追加 Pure Mermaid Mode 的工具限制）。
     - `resolveInteractionKey(scope, policy, event)` 回傳與容器無關的 `InteractionCommand`；`Page` 與 `Diagram` 各有一個執行器（`ShortcutsHandler`／`diagramInteractionScope`），只修改自己作用域的資料。
   - **作用域規則**：選中 `Diagram` 內部物件、或 `Diagram` 處於 `Focus` 時，按鍵一律由該 `Diagram` 作用域處理，**不會**在 `Page` 新增或修改物件（即使外層 `Diagram` 仍被 `Page` 選中）；`Page` 選中 `Diagram` 並按 `Enter` 進入 `Focus`；`Reading` 模式的 `Diagram` 作用域為唯讀。
   - **外觀與預設一致**：新物件一律經 `resolveNewNodeDefaults` 與 `buildToolCreationPayload`／`buildLastCreatedTypePayload`（`Page` 的 `addNode` 與 `Diagram` 的 `buildDiagramInnerNode` 共用），`Shape` 圖形使用同一個 `buildShapeGeometry`，因此 `Diagram` 內生成的 `Shape`、`Text`、`Image`、`Line`、`Frame`、`Diagram`、`MindMap` 與 `Page` 上完全一致；`Floating Action Bar` 以 `NodeBarScope`／`EdgeBarScope` 綁定作用域，`Page` 與 `Diagram` 使用同一組元件。
   - **`MindMap` 邊界**：`MindMap` 既有互動層（`activeMindMapSelection`、`handleActiveMindMapKeyDown`、`MindMapInnerItems`）不遷移、行為不變；建立於 `Diagram` 內的 `MindMap` 直接使用 `MindMap` 自己的互動層（`resolveMindMapByPath` 僅新增「先穿過 `Diagram` 文件再進入 `MindMap`」的路徑解析）。日後 `MindMap` 可替其作用域掛上自己的 `InteractionPolicy` 而不必改動解析器。
   - **已知限制**：巢狀 `Diagram`（`Diagram` 內的 `Diagram`）尚不支援獨立 `Focus`（`focusedDiagramId` 仍為頂層 `Diagram`），對其按 `Enter` 為無動作。

