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
6. **手勢起點在 Mermaid 面板內時，畫布 `wheel` 監聽一律讓出**：凡 `wheel` 事件目標位於 `data-wheel-region="true"` 區域（Mermaid 面板）內，主畫布與 Focus 子畫布的監聽（`isWheelRegionTarget`，於 `handleReactFlowWheelEvent` 與 `Canvas.tsx` 最前段判斷）不再處理，且判斷在 `sharedWheelGestureOwner` 的 12px 游標鎖定之前，不受前一次畫布手勢的鎖定影響；編輯器因此能以水平滾輪（含 `Shift`、`Ctrl`、`Cmd` 或帶微小垂直位移的 `deltaX`，`deltaMode` 行／頁會換算為像素）左右捲動。游標在畫布區域時側滾輪維持縮放。
7. **`Cmd`／`Ctrl` + 滾輪永不整頁縮放**：`installBrowserZoomGuard` 於 `window` 以 capture 階段對所有 `ctrlKey`／`metaKey` 的 `wheel` 呼叫 `preventDefault()`，不論 Pinch Deadzone、Pan 冷卻、縮放上下限或游標是否在畫布上，避免瀏覽器整頁縮放連同工具列、標題列一起放大（參見 ADR-0006）。
8. **實機滾輪診斷 `?wheelDebug=1`（僅開發用，預設關閉）**：網址加上 `?wheelDebug=1`（如 `http://localhost:5173/?wheelDebug=1`）會在左下角顯示浮層（`data-testid="wheel-debug"`），列出最近一次 `wheel` 的 `deltaX`／`deltaY`／`deltaZ`、`deltaMode`、`shift`／`ctrl`／`meta`／`alt`、目標元素與處理層（`editor`、`canvas` 或 `none`）及 `defaultPrevented`；未加參數時不註冊監聽也不輸出 UI。**請遇到側滾輪問題的使用者用它收集資料**：在 Mermaid 編輯器內與畫布上各捲一次側滾輪（含 Shift），把浮層內容貼到 #85，再依實機數值校正 `routeEditorWheel`（目前：未按修飾鍵時 `|deltaX| >= |deltaY| * 0.5` 視為水平；`Shift` 取較大軸；編輯器只能橫向捲動時單獨的 `deltaY` 也橫向捲動）。
9. **帶 `Ctrl` 的純垂直滾輪在編輯器內視為水平捲動**：Logitech Options+ 等驅動會把側滾輪對應為「縮放」，實機送出 `ctrl: true`、`deltaX: 0`、小數 `deltaY`（`?wheelDebug=1` 實測，Page 與 Focus 一致）。`routeEditorWheel` 對 `ctrlKey && !metaKey && deltaX === 0 && deltaY !== 0` 回傳 `scrollLeftBy = deltaY`（`deltaMode` 換算像素）並消耗事件；畫布區的 `Ctrl` 滾輪仍為縮放，`Cmd` + 垂直與一般垂直滾輪維持原行為。
