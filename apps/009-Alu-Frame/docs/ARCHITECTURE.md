# 架構

## 技術選擇
React + TypeScript + Vite + 原生 Three.js + Zustand。
不用 React Three Fiber：拖拉繪製需要直接控制指標事件與 ghost 幾何，一個 `Viewport` 類別比宣告式包裝簡單。
XML 用 `@xmldom/xmldom`：Node 與瀏覽器行為一致，保留未知節點方便回寫。

## 分層
```
ui/      React 面板
view/    Three.js 視窗、相機、指標互動
store.ts Zustand：文件 + 復原堆疊 + 工具狀態
scene/   .scene ⇄ 內部文件
core/    純函式：型錄、截面、幾何、接點、吸附、BOM、編輯指令
```
`core/`、`scene/` 不碰 DOM。

## 座標
單位 mm。右手系，**Y 向上**，地面 Y=0（與 MayCAD 相同）。
型材局部座標：原點在起端截面中心，沿局部 **+Y** 長出；截面寬在局部 X、高在局部 Z。姿態存 `position` + 四元數 `quaternion [x,y,z,w]`。

## 資料模型（專案檔 `*.aluframe.json`）
```ts
Doc { format:'alu-frame', version:1, name, autoConnect,
      profiles[], accessories[], panels[], joints:{[key]:JointChoice}, hardware[], scene? }
```
- 接點**不儲存位置**，由型材幾何即時推導（`core/joints.ts`）；`joints` 只記使用者的覆寫。移動型材後連接件自然跟著走或消失。
- 掛在型材端的配件（端蓋、腳）只記 `hostId` + `end`，位置推導。匯入來的自由配件存絕對姿態。

## 復原 / 重做
文件是不可變資料。每個編輯指令是 `(doc) => newDoc`；`commit` 把舊文件推入 `past`，上限 200。拖曳期間只更新預覽，放開才 commit 一次。

## 測試接縫（seam）
`core/*` 的公開函式、`store` 的 action、`scene` 的 `parseScene/writeScene`、相機純函式，以及瀏覽器層的 Playwright。
任務要求自主執行，接縫由 Agent 自行決定，未先逐一向開發者確認。
