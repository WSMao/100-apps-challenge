# Algorithm

> 用動畫與逐步解說，快速看懂技術概念背後的運作邏輯。

## 核心痛點與特色

1. **文件太長**：只講架構與主要流程，每個主題結尾整理重點。
2. **看文字想像不出來**：用動畫呈現「誰傳什麼給誰」。
3. **只能被動閱讀**：可切換情境（GET／POST、金鑰撤銷、授權碼被偷）、親手試算 RSA。

## 使用者指南

1. 在首頁搜尋，或用分類、標籤篩選主題；可依名稱、分類、步驟數等排序，並切換格狀／列表顯示。
2. 按「播放」從頭看到尾（可開啟「循環播放」，用速度拉桿放慢或加快），或用「上一步／下一步」、方向鍵、步驟清單自己一步步看。
3. 右上角切換深色／淺色。

滑鼠移到左上角「algorithm」字樣，會有光點沿筆畫流動。

### 編輯內容（僅限本機）

用 `npm run dev` 啟動後，頁首會出現切換按鈕：閱讀中顯示筆（按下進入編輯），編輯中顯示書本（按下回到閱讀）。編輯模式下虛線框住的文字可直接點選修改，離開欄位或按 Enter 即儲存（多行內容用 Enter 換行，離開欄位儲存；Esc 取消），標籤可新增與刪除。
部署上線或直接開啟 `index.html` 時沒有切換鈕，網站是唯讀的；部署時不需要 `server.js`。

目前主題：HTTP 請求、公鑰與私鑰、API Key 與 Token、OAuth 2.0、Passkey 通行金鑰、端對端加密。

## 開發者指南

### 技術棧

原生 HTML / CSS / JavaScript，不需安裝套件與建置；本機編輯用 Node 內建模組寫的 `server.js`；圖示取自 [Lucide](https://lucide.dev)（ISC 授權，收錄於 `src/icons.js`）；資料只用 `localStorage` 記住主題顏色、排序、顯示方式與播放速度。

### 架構

```text
index.html           進入點
src/app.js           首頁、搜尋、主題播放器
src/topics/*.js      各主題內容（資料）
src/core.js          主題註冊、搜尋、排序、RSA 運算
src/editor.js        本機編輯模式
src/topics-meta.js   主題名稱、標籤與網頁上改過的文字
server.js            本機編輯伺服器
src/icons.js         用到的 Lucide 圖示
assets/logo.svg      瀏覽器分頁圖示
```

### 本機執行

```bash
npm run dev    # 可編輯模式 http://localhost:5180 ；直接開啟 index.html 則為唯讀
npm test       # Node 內建測試
```

### 新增主題

1. 在 `src/topics/` 新增一個檔案，呼叫 `Lab.register({...})`（可參考 `http.js`），並在 `src/topics-meta.js` 加上名稱與標籤。
2. `steps` 回傳陣列，每一步為 `{ from, to, title, text, code }`；增減步驟只要增減陣列項目。
3. 在 `index.html` 加上對應的 `<script>`，並更新 `tests/core.test.js` 的主題清單與數量、`tests/meta.fixture.js`。

網頁上改過的文字是以「原文 → 新文字」記錄；之後若在主題檔裡改了原文，該筆修改就不再套用。

範例中的金鑰與 token 皆為假資料。
