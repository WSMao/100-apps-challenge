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
