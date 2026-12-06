# 0005. 統一畫布側滾輪與 Trackpad Pinch 縮放及防誤觸手勢仲裁

Status: accepted

我們將主畫布（`Canvas.tsx`）、Focus Diagram 子畫布（`FocusDiagramModal.tsx`）與 MindMap 視口（`MindMapViewportCanvas.tsx`）的滾輪與觸控板縮放行為統一，並在 `src/utils/canvasWheelViewport.ts` 建立共用的 `computeCanvasWheelViewport`、`createWheelGestureGuard` 與 `handleReactFlowWheelEvent`，解決滑鼠側滾輪與 Trackpad 雙指拖曳／Pinch 並存時的誤觸問題：

1. **原生 `{ passive: false, capture: true }` 滾輪攔截**：主畫布與 Focus 子畫布改以原生 non-passive capture listener 攔截縮放事件並呼叫 `preventDefault()`，確保 Trackpad Pinch（`ctrlKey`）與側滾輪只縮放畫布本身，不觸發瀏覽器整頁縮放或上一頁手勢。
2. **三層防誤觸仲裁（`createWheelGestureGuard`）**：
   - **按鍵拖曳封鎖**：`e.buttons !== 0`（含 Trackpad 2 指右鍵拖曳畫布與 3 指左鍵選取／拖曳）或 MindMap 主動平移期間，一律封鎖滾輪縮放。
   - **Pinch Deadzone 與 Pan 冷卻**：非修飾鍵捲動平移後 `180ms` 內忽略零星 `ctrlKey` 事件；Pinch 需累積超過 `4px` 才啟動縮放，濾除雙指移動時的指距微抖。
   - **垂直捲動冷卻鎖定側滾輪**：最近 `250ms` 內出現過 `deltaY !== 0` 時，慣性尾段的純 `deltaX` 不觸發側滾輪縮放，避免斜向雙指滑動尾段誤縮放。
3. **游標座標鎖定手勢歸屬（`sharedWheelGestureOwner`）**：以起手時的游標座標 `(clientX, clientY)` 鎖定 `wheel` 控制權（`'page'` 或特定 MindMap `Element`）。只要游標未移動超過 `12px`，即使畫面滑動讓 MindMap 移至游標正下方也不會切換控制權；直到使用者實際移動游標（`> 12px`）才重新判定目標。
4. **靈敏度調校**：Trackpad Pinch（`ctrlKey && !metaKey`）縮放係數為 `0.012`，`Cmd + 滾輪` 與純側滾輪維持 `0.002`；畫布與 MindMap 捲動平移速度（`panOnScrollSpeed` / 平移係數）調整為 `4`。
5. **Mermaid 編輯器自行接收水平滾輪**：Mermaid 編輯器（`MermaidEditor`，Page 與 Focus、`DiagramMermaidPanel` 與 MindMap Focus 皆同）以原生 non-passive capture listener 處理水平輸入（`deltaX`、`Shift` + 垂直滾輪或以水平為主的斜向手勢，由 `utils/editorWheel.ts` 的 `routeEditorWheel` 判定）：直接增減編輯器 `scrollLeft` 並 `preventDefault()` + `stopPropagation()`，不再依賴原生捲動，因此側滾輪不會被畫布側滾輪縮放、平移或瀏覽器上一頁手勢吃掉；純垂直與 `Cmd`／`Ctrl` 滾輪維持原行為。
