# 調研紀錄（2026-12-23）

## 1. MayCAD 是什麼
MayTec 提供的免費鋁型材規劃軟體（Windows 64-bit、需 OpenGL 3.3），同源產品名為 Framexpert。可拖放型材、連接件、輪腳、板材，輸出零件表／裁切清單，匯出 STEP / DXF / PDF。

## 2. 操作邏輯（本專案要還原的心智模型）

| 主題 | MayCAD 行為 | 來源 |
| --- | --- | --- |
| 拉型材（Extrude，快捷鍵 E） | 從型材庫（依系列分頁）選截面 → 回到設計畫面 → 點起點、點終點；或點起點後直接輸入長度。上限 6 m | V1、B1 |
| 斜向型材（A） | 角度限 45°–90° | V1、B1 |
| 自動連接 | 兩型材相接（或第二根起點落在前一根上）時自動加 MayTec 連接件，接點以**藍色帶**表示 | V1 |
| 編輯連接件 | 工具列「Edit Connectors」→ 所有接點顯示綠色帶 → 點接點 → 點紫色方框 → 列出可用連接件，點選更換或旋轉 | V2 |
| 右鍵選單 | 剪下／複製／刪除 + Stretch、Move、Rotate、Hide、Alter Connection | V3、B1 |
| Stretch | 型材兩端出現藍色箭頭，可拖或輸入數值；正數加長、負數縮短 | V3 |
| Move | 選取後出現紅／黃／藍三向箭頭，可拖或輸入尺寸 | V3 |
| 多選 | 按住 Ctrl | V3 |
| 隱藏 | Hide；上方勾「Show hidden」恢復 | V3 |
| 檢視連接件內部 | 滾輪縮放，按住 Alt 透視 | V2 |
| 視角 | 中鍵拖曳旋轉、右鍵拖曳平移、滾輪縮放；F／C 置中 | B2、B3 |
| 拉伸快捷鍵 | T | B4 |

B 系列快捷鍵來自非官方的中文影片簡介與整理文，版本較舊，**未在實機驗證**。

## 3. 常見鋁擠型設計需求
工作台、機架、模擬賽車架、櫥櫃。需要：截面系列一致（20/30/40/45）、角碼與內置連接件、端蓋、調整腳與輪腳、層板、裁切清單（同規格同長度彙總、定尺料支數）。

## 4. `.scene` 研究
結果見 [SCENE_FORMAT.md](./SCENE_FORMAT.md)。

## 5. 來源
- V1 https://www.youtube.com/watch?v=Auyp5tMVFxI （MayTec USA：Extrude Profile，讀逐字稿）
- V2 https://www.youtube.com/watch?v=WHiLAKRUP7c （MayTec USA：Display & Edit Connectors，讀逐字稿）
- V3 https://www.youtube.com/watch?v=jhehx1p_SbM （MayTec USA：Right Click Functions，讀逐字稿）
- B1 https://www.bilibili.com/read/cv22846544/ （只看到搜尋摘要；直接讀取遇驗證碼，未繞過 → BLOCKED）
- B2 https://www.bilibili.com/video/BV1vt421L75P/ （搜尋摘要）
- B3 https://www.douyin.com/shipin/7349599171986442250 （搜尋摘要）
- B4 https://www.douyin.com/search/maycad （搜尋摘要提到 T 鍵拉伸；原始影片網址未取得）
- https://www.youtube.com/watch?v=-my-vEvWKNo （逐字稿只有背景音樂，無資訊）
- https://bitfab.parts/blog/aluminum-extrusion-design-software/
- https://map-inc.ca/downloads
- https://www.ywsj365.com/archives/yong-lv-xing-cai-diy-she-bei-ji-jia--yi-maycad-zhong-wen-ban-wei-li
- https://pdf.directindustry.com/pdf/maytec/maycad-1-2023/21276-917589.html （403，未取得）
- https://github.com/wubianluori/maycad-mcp （格式文件與 16 個樣本，MIT）
- https://github.com/yuling0320/maycad-mcp （樣本，未標示授權）
- https://github.com/djpr1me/Sim-Rig-Cockpit （實際專案樣本，CC0）
