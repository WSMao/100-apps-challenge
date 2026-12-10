# 0009. 介面語言：自訂的型別化字串表（English／繁體中文）

Status: accepted（#189）

#188 先把介面統一為英文，#189 加入多語言。我們選擇**自訂的輕量字串表**，而不是 i18next 等函式庫：

1. **字串表是有型別的物件**：`src/i18n/en.ts` 是參考表，`Messages = typeof en`；`zh-TW.ts` 宣告為 `Messages`，少一個項目或型別不同就編譯失敗（`tests/i18n.test.ts` 也在執行期比對兩表結構、檢查沒有空字串）。需要帶入數值的項目是函式（例如 `deletesIn(days)`、`pastedSkipped(count, list)`），單複數與語序由各語言自己處理。
2. **讀取方式**：元件用 `useMessages()`（語言改變時重新渲染）；元件以外（toast、確認框、檔案選擇器、Store 的預設名稱）在顯示的當下呼叫 `messages()`。被多處共用的常數清單（工具、形狀、連接線類型、色票）以 getter 取名稱，資料本身（含作為 `data-testid` 的英文 id）不變。
3. **語言選擇**：預設「與瀏覽器相同」——瀏覽器第一偏好為 zh-TW／zh-Hant／zh-HK／zh-MO 時用繁體中文，其餘為 English；也可在設定中指定。選擇存在這個瀏覽器的 `localStorage`（每台瀏覽器的偏好，不屬於專案）；無法存取時只影響當下頁面。其他分頁透過 `storage` 事件跟著切換；選「與瀏覽器相同」時，瀏覽器語言改變（`languagechange`）也會跟著切換。`<html lang>` 跟著語言。
4. **範圍**：所有介面文字（按鈕、標籤、提示、確認框、toast、aria-label、title、placeholder），以及 App 新建物件的預設文字（新節點、新頁面、新專案的白板／頁面名稱等）。**不翻譯**：使用者內容、Seed 示範專案的內容、程式註解與文件。

**取捨**：沒有延遲載入與複雜的複數規則（兩種語言、數百條字串用不到）；新增語言時要補一份完整的表。純 TypeScript 的 engine 層（Mermaid 解析錯誤、engine 產生的預設節點名稱）尚未翻譯：engine 不應依賴介面語言，需要改成回傳錯誤代碼、由介面層轉成文字，另開 #198 處理。

**補充（#198）**：engine 建立物件時的預設名稱（New Node、Text Note、心智圖的 Main Topic、Untitled 等）改由 `src/engine/defaultLabels.ts` 取得：engine 只定義 `DefaultLabels` 介面與英文預設值，`src/i18n` 載入時以 `provideDefaultLabels()` 提供目前語言的名稱，engine 本身不 import `src/i18n`（`tests/engineDefaultLabels.test.ts` 檢查）。名稱在建立物件的當下讀取，所以切換語言後新建的物件就是新語言。心智圖主題名稱由介面層依主題 id 翻譯（`mindMapThemeName`）。**Mermaid 解析錯誤維持英文**，不翻譯。
