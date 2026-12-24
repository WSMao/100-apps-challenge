# Algorithm (008) — Product Requirement Document (PRD)

## Vision

把「事情是怎麼運作的」記錄下來並變得好懂。想複習時，打開主題、跟著動畫操作一遍，馬上掌握它的底層邏輯。

## Problem Statement

技術概念（加密、公私鑰、API Key、OAuth、HTTP 等）的資料分散又冗長，只讀文字很難想像誰傳了什麼給誰；學過之後容易忘，要重新找、重新讀。

## Solution

一個可搜尋、可分類的互動網站。每個主題用動畫與逐步解說呈現整個流程，只講架構與大方向，需要時再補細節。內容在自己電腦上編輯，上線後供他人唯讀瀏覽。

## Design Style

- **現代、簡潔、漂亮**，以幫助學習為導向：快速抓到重點，不像遊戲。
- **不放多餘的文字**：首頁直接呈現主題，沒有標語。
- **深色與淺色**兩種主題可自由切換；主色為紫色漸層，青綠色作點綴。
- **圖示**使用熱門圖示庫 [Lucide](https://lucide.dev) 的線條圖示；不滿意的再自行設計。
- **Logo** 是圓潤小寫的「algorithm」字樣，平時靜止，滑鼠移上去時光點沿筆畫流動。

## User Stories

### Phase 1: MVP

#### 尋找主題
1. [x] As a 學習者, I want 搜尋主題名稱、標籤與內文, so that 只記得片段也找得到
2. [x] As a 學習者, I want 依分類與標籤篩選, so that 快速縮小範圍
3. [x] As a 學習者, I want 排序主題, so that 用順手的順序瀏覽
4. [x] As a 學習者, I want 切換格狀與列表顯示, so that 依習慣掃視主題
5. [x] As a 學習者, I want 每個主題有多個標籤，並能用標籤文字搜尋, so that 從不同角度都找得到同一個主題

#### 理解概念
1. [x] As a 學習者, I want 用動畫看到角色之間傳遞什麼, so that 能想像整個流程
2. [x] As a 學習者, I want 一步一步點選並看到解說, so that 知道每一步在做什麼
3. [x] As a 學習者, I want 自動播放到最後或循環播放, so that 不操作也能看完
4. [x] As a 學習者, I want 切換情境（例如 GET／POST、金鑰已撤銷、授權碼被偷）, so that 比較差異
5. [x] As a 學習者, I want 在適合的主題親手試算, so that 驗證自己的理解
6. [x] As a 學習者, I want 每個主題有重點整理, so that 複習時快速抓住結論
7. [x] As a 學習者, I want 用拉桿調整播放與動畫速度, so that 看不清楚時放慢、複習時加快
8. [x] As a 學習者, I want 在情境之前看到使用前提的通識說明, so that 先有基本概念再看流程

#### 瀏覽體驗
1. [x] As a 學習者, I want 切換深色與淺色主題, so that 在不同環境舒服閱讀
2. [x] As a 學習者, I want 手機上也能正常瀏覽, so that 隨時複習

#### 維護內容（僅限本機）
1. [x] As a 作者, I want 切換閱讀與編輯模式, so that 不會誤改內容
2. [x] As a 作者, I want 直接點文字修改並自動儲存, so that 不必打開程式碼
3. [x] As a 作者, I want 新增與刪除主題標籤, so that 整理分類方式
4. [x] As a 作者, I want 在主題檔裡增減步驟, so that 依需要調整詳細程度

#### 起始內容
1. [x] As a 學習者, I want HTTP 請求、公鑰與私鑰、API Key 與 Token、OAuth 四個主題, so that 一開始就有東西可學
2. [x] As a 學習者, I want Passkey 通行金鑰主題, so that 理解刷臉或指紋為什麼能免密碼登入
3. [x] As a 學習者, I want 端對端加密主題, so that 分清楚它和只有傳輸加密的差別

### Phase 2: 上線分享 (Planned)

#### 部署
1. [ ] As a 作者, I want 把網站以靜態網頁放到 GitHub, so that 其他人可以看這些內容
2. [ ] As a 訪客, I want 上線版本是唯讀的, so that 看到的是作者整理好的內容

#### 內容擴充
1. [ ] As a 學習者, I want 陸續增加更多主題, so that 這裡成為我的觀念筆記庫

## Implementation Decisions

- 原生 HTML／CSS／JavaScript，不安裝套件、沒有建置步驟。
- 主題是資料：每個主題宣告角色、情境選項與步驟，由同一個播放器呈現；步驟數可自由增減。
- 主題名稱、標籤與網頁上改過的文字集中在一個資料檔，內文修改以「原文 → 新文字」記錄。
- 本機編輯伺服器只用 Node 內建模組，只監聽本機、拒絕其他網站的寫入請求，且只改資料檔。
- 編輯按鈕僅在「網址是本機」且「編輯伺服器回應可編輯」時建立；上線版本沒有寫入能力。
- 圖示取自 Lucide（ISC 授權）。

## Testing Decisions

- 以 Node 內建測試工具測公開行為：搜尋、篩選、排序、播放順序、RSA 運算、各情境步驟的完整性。
- 編輯伺服器以實際 HTTP 請求測試：儲存、內容驗證、拒絕外部請求、不外洩隱藏檔。
- 動畫、版面與編輯操作在真實瀏覽器確認（桌面與手機寬度）。

## Out of Scope

- 線上編輯、登入、資料庫與多人協作。
- 在網頁上新增主題或編輯步驟的結構（增減步驟需改主題檔）。
- 按鈕文字、固定標題與試算結果的網頁編輯。

## Further Notes

- 本儲存庫是 monorepo，網站位於子資料夾；GitHub Pages 需要設定只發布本 app 的靜態檔案（`index.html`、`src/`、`assets/`），`server.js`、`tests/`、`design/` 不需發布。
- 上線後要更新內容：本機編輯 → 提交 → 推送 → 重新部署。
