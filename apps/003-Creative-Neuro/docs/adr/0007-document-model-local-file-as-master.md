# 0007. 文件模式：本機檔案為正本，IndexedDB 為草稿與快取

Status: accepted

專案原本只存在瀏覽器 IndexedDB。IndexedDB 依網址來源（含端口）分開，換端口、換瀏覽器或清除網站資料就看不到專案，使用者也無法自行備份或搬移。我們改採文件型軟體的模式（#133）：

1. **每個專案記錄一個儲存位置（`ProjectLocation`）**：`draft`（僅 IndexedDB，尚無檔案）或 `file`（本機 `.neuro.json`，瀏覽器支援時附帶 `FileSystemFileHandle`）。新專案、Seed 專案與匯入的 `.neuro.json` 一律從 `draft` 開始；使用者存檔後才變成 `file`，此時檔案是正本，IndexedDB 只是快取。日後的雲端後端以新的 `kind` 擴充。
2. **位置不放在 `Project` 上**：Undo／Redo（Zundo）追蹤整個 `project`，若位置放在其中，存檔後按 Undo 會把專案退回 `draft`。因此位置是 Store 上獨立的 `projectLocation` 欄位，不在 Zundo 的 `partialize` 內，只隨 IndexedDB 記錄保存，也不會寫進匯出的 `.neuro.json`（檔案 handle 無法序列化，且位置屬於這台機器，不屬於文件內容）。
3. **舊資料不做 Dexie schema 升級**：`location` 不是索引欄位，舊記錄沒有此欄位時在讀取時（`validateAndSanitizeProjectRecord`）一律視為 `draft`，避免一次性的升級腳本。
4. **儲存層介面（`ProjectRepository`）**：專案的 `load`／`save`／`list`／`delete` 經由這個介面，目前只有 IndexedDB 實作（`createIndexedDbProjectRepository`）。本機檔案與雲端後端實作同一介面接入，Store 不直接操作 Dexie 資料表。`settings`（如 `lastActiveProjectId`）與 `assets` 不屬於此介面。

**取捨**：File System Access API 只有 Chromium 系瀏覽器支援；Safari／Firefox 上 `file` 位置退化為「下載檔案」，草稿仍存在 IndexedDB。

**補註（#129、#168）**：第 3 點「不做 Dexie schema 升級」指的是 `location` 欄位。#129 為了列表不讀專案內容，新增 schema v3 的 `summaries` 表（每個專案一列：名稱、修改時間、頁數、位置、檔名）。這仍不需要一次性升級腳本：列表時發現缺摘要的專案（v2 舊資料）就讀一次補上。專案與摘要在同一個 transaction 寫入；會寫到專案的 transaction 一律包含 `projectWriteTables()` 列出的所有表。

**補註（#173）**：`file` 專案的名稱一律取自檔名（去掉 `.neuro.json`），讀檔時覆寫 JSON 內的名稱；草稿另存新檔時，專案名稱改為所選的檔名。這樣檔案是名稱的唯一來源，在磁碟上改檔名就等於改專案名稱，不會出現「檔名與專案名稱不一致」。代價是 App 內不能改 `file` 專案的名稱（瀏覽器的 File System Access API 不保證能改檔名）。

**補註（#174、#178）**：讀取 `.neuro.json` 一律以檔名為專案名稱，也包含 Logo 選單「Open Project」匯入成草稿的檔案。Workspace 的 Home 列是列表「不讀專案內容」的唯一例外：要知道某個 Home 檔案對應哪個已知專案（顯示描述、開啟日期、藍點），只讀「檔名相同」的專案紀錄取出檔案 handle，再用 `isSameEntry` 確認是同一個檔案。通常只有零到一筆。
