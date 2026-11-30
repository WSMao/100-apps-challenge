# 0004. 將 MindMap 升級為獨立畫布物件並支援多中心節點與巢狀結構

Status: accepted

取代 ADR-0002。我們將 `MindMap` 提升為工具列中的獨立一等公民物件（而非僅作為 `Diagram` 內部的單一根節點模式），使 `MindMap` 具備獨立的外框顯示區域、內容縮放（側滾輪 + `Fit`）與捲動、Reading / Direct Editing / Focus 三態切換、多中心節點（`Main` 與 `Floating Node`）、多類型節點（包含巢狀 `MindMap` 與 `Diagram`）、`Branch` 與 `Connector` 分離、`Summary` 與獨立 `Boundary` 物件，以及 Focus Mode 左側可選的 Mermaid 匯入與非破壞性雙向同步。
