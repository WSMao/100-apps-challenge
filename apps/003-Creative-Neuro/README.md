# 003 - Creative-Neuro

> 以無限白板打造視覺化思考工具，讓各種形式的視覺化內容，能夠同時呈現並關聯。同時能與 AI 以文字或語音即時交互，共同協作激發創意。

[![Status](https://img.shields.io/badge/Status-Active-emerald.svg)]()
[![License](https://img.shields.io/badge/License-MIT-blue.svg)]()
[![React](https://img.shields.io/badge/React-19-blue.svg)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)]()

---

## 🎯 核心痛點與特色 (Why Creative-Neuro?)

1. 市面上有許多好用的「心智圖」、「流程圖」以及「自由白板」的繪圖工具，但鮮少有同時做好這三種解決方案的工具。你可能需要個別向三家廠商付費以取得最好的使用體驗。
2. 流程圖也有分手動拖放建置以及靠 Mermaid 語法定義並自動排版建置的兩種方式。
   
  是否能打造一個集各個優質軟體的優點於一身的創意激發工具？
  - 同時支援「心智圖」、「流程圖」以及「自由白板」甚至「HTML 網頁互動式頁面」
  - 能透過程式快速生成 Mermaid 語法並自動 Layout 的同時，保留手動調整的權利。

  是否能在 AI 時代下，與 AI 即時互動，共同以視覺化的方式進行腦力激盪。

---

## 💡 使用者指南 (User Guide)

### 快速開始
1. **多頁工作區**：啟動後自動載入展示專案（包含心智圖發想、系統架構圖與 Mermaid 複合圖三頁），可透過頂部 Page Tabs 切換或點擊「Reset Demo」重置範例。
2. **極速發想**：點擊任一心智圖節點，敲擊 `Tab` 產生子節點，或敲擊 `Enter` 產生並排兄弟節點。
3. **專注圖表模式**：雙擊畫布上的 `Diagram` 節點（或點擊卡片右上角 Focus 按鈕），即可進入全螢幕雙欄專注模式（左側 CodeMirror 6 編輯 Mermaid 原始碼，右側即時視覺化並支援 Auto-ELK 與手動微調）。
4. **無損匯出與分享**：點擊右上角「Export / Import」，可匯出 `.neuro.png`、`.neuro.svg`、`.neuro.json` 或 `.mmd`。匯出的圖片可直接拖曳回畫布還原所有編輯歷史與座標。

### 常用快捷鍵 (Keyboard Shortcuts)

| 快捷鍵 / 操作 | 功能說明 | 適用場景 |
| :--- | :--- | :--- |
| `Tab` | 新增子節點 (Child Node) | 向右衍生下一層發想 |
| `Enter` | 新增並排兄弟節點 (Sibling Node) | 同層級快速發想排隊 |
| `⌥ + ↑ / ↓ / ← / →` | 智慧避障向指定方向新增節點 | 四向任意維度發想 |
| `單擊節點 + 打字` | 行內即時編輯文字（支援 IME 首字保護） | 極速改字與思維輸入 |
| `Space` | 在現有文字末端追加內容 | 快速追加關鍵字 |
| `雙擊 Diagram 卡片` | 進入全螢幕專注編輯模式 | Mermaid 與視覺畫布雙欄同步 |
| `Cmd + Z` / `Cmd + Shift + Z` | 無限次復原 (Undo) / 重做 (Redo) | 歷史回滾與操作防呆 |
| `Delete` / `Backspace` | 刪除選取之節點、群組或連線 | 清理畫布物件 |
| `V` / `S` / `T` / `C` / `D` / `F` | 切換工具（選取 / 形狀 / 文字 / 連線 / 手繪 / 容器） | 工具列切換 |

---

## 🛠️ 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)

- **前端核心**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Lucide React
- **畫布與圖元渲染**：`@xyflow/react` (React Flow v12, HTML DOM + SVG 混合渲染) + `perfect-freehand` 手繪筆跡
- **自動排版引擎**：`elkjs` (Eclipse Layout Kernel，支援複合子圖與階層式自動佈局)
- **程式碼編輯器**：CodeMirror 6 (`@codemirror/view`, `@codemirror/state`, `@codemirror/lang-markdown`)
- **狀態管理與撤銷復原**：Zustand v5 + Immer + Zundo (Undo/Redo 歷史棧)
- **本機持久化**：Dexie.js v4 (IndexedDB 離線優先，內建 500ms Debounce 防抖存檔)
- **圖片匯出與無損封裝**：`html-to-image` + `pako` (zlib 壓縮嵌入 PNG `tEXt` chunk 與 SVG Metadata)
- **自動化測試體系**：Vitest + Node 22 原生測試執行器 + Headless Chrome CDP 真實瀏覽器測試

### 五層模組化架構 (Bottom-Up 5-Layer Architecture)

```
Layer 5: Workspace & UI (頂部 Page Tabs、懸浮工具列、全域快捷鍵協同器、匯出視窗)
   ▲
Layer 4: Dedicated Editors (CodeMirror 6 雙向專注編輯器、屬性面板)
   ▲
Layer 3: Canvas & Primitives (@xyflow/react 節點、跳線邊緣、手繪塗鴉、Frame 容器)
   ▲
Layer 2: Core Engines (Mermaid AST 對帳、ELK 佈局、AABB 碰撞避障、SVG 跳線幾何引擎)
   ▲
Layer 1: State Store & Persistence (Zustand 領域切片、Zundo 歷史棧、Dexie 本機持久化)
```


### 本機開發與指令 (Getting Started)

```bash
# 1. 安裝子專案依賴
pnpm -C apps/003-Creative-Neuro install

# 2. 啟動 Vite 本機開發伺服器 (支援 HMR 熱重載)
pnpm -C apps/003-Creative-Neuro dev

# 3. 執行測試套件
pnpm -C apps/003-Creative-Neuro test:unit    # Vitest 單元測試
pnpm -C apps/003-Creative-Neuro test:engine  # 核心演算法引擎測試 (純函數)
pnpm -C apps/003-Creative-Neuro test:domain  # Store 領域切片與持久化測試
pnpm -C apps/003-Creative-Neuro test:e2e     # 原生 Headless Chrome CDP 測試

# 4. 執行型別檢查與生產環境打包
pnpm -C apps/003-Creative-Neuro build
```

### 登入設定 (Supabase + Google，ADR-0011)

所有人都要用 Google 帳號登入才能使用 Neuro。登入只經過 `src/auth/`（`getAuth()`／`useAuth()`），其他程式不直接呼叫 Supabase 登入。

> **設定精靈**：`./scripts/setup-cloud.sh` 一步一步帶你建立兩個 Supabase 專案、Google 登入、Vercel 部署與測試帳號（#316），並把本機需要的值寫進下面的檔案。重建環境時再跑一次即可；已存的值按 Enter 沿用。

1. 在 `.env.development.local` 填入 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_PUBLISHABLE_KEY`（`sb_publishable_...`，見 `.env.example`）。**不要放在 `.env.local`**：E2E 版本（`--mode e2e`）也會讀 `.env.local`，放了就不再用假登入，E2E 會失敗；`.env.development.local` 只有 `pnpm dev` 讀。本機開發與 Vercel Preview 用**測試用** Supabase 專案，Production 用**正式用**專案。**絕不可把 `sb_secret_...` 放進前端或加 `VITE_` 前綴。**
2. Supabase 後台 Authentication 開啟 Google 登入。
3. **允許網址只列固定網址，不用網域萬用字元**（#315）：
   - **Google OAuth 用戶端**的 Authorized redirect URIs 只有 Supabase 的回呼網址 `https://<專案 ref>.supabase.co/auth/v1/callback`（測試用與正式用各一個用戶端）；JavaScript origins 留空。Google 只把使用者送回 Supabase，不直接回到 App。
   - **Supabase** 的 Authentication → URL Configuration（Redirect URLs）才列 App 的網址，`/**` 代表該網址底下任何路徑：
     - 測試用專案：`http://localhost:5173/**` 與 Vercel Preview 的固定網址（003 分支網址，不用 `*.vercel.app`）
     - 正式用專案：Vercel Production 的固定網址
   - 正式用專案關閉 Email 登入，只允許 Google。
4. `pnpm dev` 固定使用 5173 埠，埠被占用時直接失敗、不自動換埠：登入狀態依網址來源保存，換埠就要重新登入。
5. 沒填上述兩個變數時：`pnpm dev` 與 E2E 版本用**假登入**（登入畫面的按鈕直接登入，不經網路、不需要帳號）；正式打包版本會顯示設定錯誤。
6. AI 代理 `/api/ai`（含 `/api/ai/status`）只接受已登入的請求：前端帶 `Authorization: Bearer <登入憑證>`，伺服器向 Supabase（`/auth/v1/user`，用 publishable key 與使用者憑證，不用 secret key）確認；未登入、無效或過期回 401。假登入的憑證 `fake-access-token` 只有本機 `pnpm dev` 在**沒設** Supabase 變數時才被接受；設了 Supabase 變數、`vite preview` 與線上部署一律不接受。

登入狀態由 Supabase 用戶端存在瀏覽器並自動更新；重新整理、重開瀏覽器或重啟 `pnpm dev` 都不必重新登入。登出在「設定」視窗。伺服器函式需要使用者身分時，用 `await getAuth().getAccessToken()` 取得 Bearer token。

### 雲端專案設定 (Supabase 資料庫，ADR-0010 / ADR-0011)

雲端專案是 `Project Location` 的第三種位置（`Cloud`）。資料存取只經過 `Project Repository`：`src/db/index.ts` 的 `repositoryFor()` 依專案位置選擇本機（IndexedDB）或雲端（`src/cloud/`），Store 與畫布工具不直接碰 Supabase。這一版只處理連線中的情況，離線與衝突見後續票。

1. **資料表結構**在 `supabase/migrations/`，可重複套用。把檔案內容貼到測試用與正式用 Supabase 專案的 SQL Editor 執行（或用 Supabase CLI 的 `supabase db push`）。結構只用一般 PostgreSQL；唯一的 Supabase 專屬部分是 `auth.uid()` 與 `auth.users`，集中在 migration 檔案內。
2. **資料列權限（RLS）預設全部拒絕**：`projects` 表開啟 RLS 並 `force`，每一列記錄擁有者 `owner_id`（由資料庫以 `auth.uid()` 填入，前端不傳），只有擁有者能讀、寫、刪；未登入（`anon`）沒有任何權限。表上有 `version` 欄位（每次寫入由資料庫加一）與 `updated_at`，給之後的衝突處理（#325）使用。
3. 前端只用 publishable 金鑰，以登入使用者的身分連線，與登入共用 `src/auth/index.ts` 的同一個 Supabase 用戶端（`getSupabaseClient()`）。沒填 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_PUBLISHABLE_KEY` 時，`pnpm dev` 與 E2E 版本改用**假雲端資料庫**（存在瀏覽器 `localStorage` 的 `creative-neuro:fake-cloud`，只有登入的假帳號看得到自己的專案）。
4. **跨帳號測試**（`tests/cloudCrossAccount.test.ts`）要在**測試用** Supabase 專案執行，需要兩個 Email＋密碼的測試帳號（Google 登入無法自動化），並設定 `SUPABASE_TEST_URL`、`SUPABASE_TEST_PUBLISHABLE_KEY`、`SUPABASE_TEST_USER_A_EMAIL`、`SUPABASE_TEST_USER_A_PASSWORD`、`SUPABASE_TEST_USER_B_EMAIL`、`SUPABASE_TEST_USER_B_PASSWORD`（放在 git 忽略的 `.env.test.local` 或 shell）。沒設定時整個檔案會略過並印出缺少哪些變數。**絕不可指向正式環境。**
5. **雲端專案的圖片**（#321）存在 Supabase Storage 的私有 bucket `project-assets`（建立與存取規則在 `supabase/migrations/20261217010000_cloud_project_assets.sql`，同樣貼進 SQL Editor 執行）。檔案路徑是 `<擁有者 id>/<專案 id>/<圖片 id>`（旁邊多一個 `.meta.json` 記錄尺寸與檔名），規則只允許路徑第一層等於自己 `auth.uid()` 的檔案被讀、寫、刪。圖片的存取在 `src/db/index.ts` 的 `saveAsset` / `getAsset` / `deleteAsset` / `getAssetsForProject` 依專案位置分流（雲端專案走 `src/cloud/cloudAssets.ts`，本機專案維持 IndexedDB）；畫布與 AI 圖片功能不需知道圖片在哪。刪除雲端專案時一併刪掉它的圖片。沒設定 Supabase 時改用**假檔案儲存**（`localStorage` 的 `creative-neuro:fake-cloud-files`，容量有限，只適合開發與 E2E）。跨帳號圖片測試是 `tests/cloudStorageCrossAccount.test.ts`，使用與第 4 點相同的環境變數，沒設定時略過。雲端專案暫時沒有「另存新檔」與「複製」（圖片需依專案複製，尚未支援）。

**Supabase secret 金鑰（`sb_secret_...`）的使用處：只有一處。**

1. `server/supabaseAccountBackend.ts`（#326 刪除帳號）：環境變數 `SUPABASE_SECRET_KEY`（只放伺服器環境，不加 `VITE_`；本機放 git 忽略的 `.env.development.local`，Vercel 放 Preview／Production 各自的環境變數）。理由：刪除登入帳號（`auth.admin.deleteUser`）必須跨越使用者權限。函式 `POST /api/account/delete`（本機是 Vite 外掛 `server/viteDeleteAccountPlugin.ts`，線上是 `api/account/delete.ts`，同一份核心 `server/deleteAccount.ts`）先用 publishable 金鑰向 Supabase 驗證 Bearer 憑證、得到使用者本人 id，**只刪該 id** 的專案列與 Storage 檔案，最後才刪登入帳號；請求內容裡的任何 id 一律忽略。沒設金鑰回 503；沒有 Supabase 變數一律 401。`tests/cloudSupabaseRows.test.ts` 的守門測試確保 `src/` 沒有任何 secret 金鑰，`server/` 也只有這一個檔案能出現它。

其餘所有雲端專案的讀寫都以登入使用者的身分、受 RLS 限制。日後若有伺服器端工作必須跨使用者，要先在這裡登記使用處與理由。

**匯出與刪除帳號（#326）**：雲端專案列的選單有「下載」（含圖片的 `.neuro.json`，可直接匯入成本機專案）；工作區「雲端」區的「匯出全部資料」會為每個雲端專案各下載一個 `.neuro.json`（不需要壓縮套件、每個檔案本身就能匯入；瀏覽器可能詢問是否允許多個下載）。刪除帳號在「設定」視窗：要輸入確認文字，會刪除雲端專案、雲端圖片與登入帳號，無法復原；這台裝置上的本機資料不受影響。沒設定 Supabase 時（`pnpm dev`、E2E）用假帳號：由瀏覽器清掉假雲端的列、檔案與該帳號的雲端快取後登出。

### MCP 伺服器（外部 AI 連接 Neuro，#330）

外部 AI（例如 Claude Desktop、Claude Code）加入 Neuro 的 MCP 網址後，使用者用自己的 Neuro 帳號授權一次，AI 就能看到工具清單並列出該使用者的**雲端專案**與其中的 `Page`（最近更新的在前；只存在裝置上的本機專案與別人的專案永遠不會出現）。目前的工具：`list_projects`、`get_project`（畫布工具由後續票加入）。

- **網址**：線上是 `https://<網域>/mcp`，本機是 `http://localhost:5173/mcp`（Vite 外掛 `server/viteMcpPlugin.ts`；線上是 `api/mcp.ts`，同一份核心 `server/mcpFunction.ts`，只是一般的 `Request` → `Response` 函式）。`/.well-known/oauth-protected-resource`（與 `/.well-known/oauth-protected-resource/mcp`）告訴 AI 去哪裡授權；`vercel.json` 的 `rewrites` 負責把這些路徑導到 `api/`，並把 `/consent` 導到 `index.html`。
- **授權**：用 Supabase Auth 內建的 OAuth 2.1 伺服器（動態用戶端註冊、PKCE）。Neuro 這端是「資源伺服器」＋「授權同意頁」：未授權呼叫 `/mcp` 回 401 與 `WWW-Authenticate`（訊息要使用者先授權）；同意頁是 App 本身，網址帶 `?authorization_id=<id>` 時顯示（不論路徑；`src/auth/oauthConsent.ts`、`src/components/workspace/OAuthConsentPage.tsx`）。未登入會先要求登入，登入後回到同一個授權要求。
- **資料存取**：伺服器用該使用者自己的存取憑證（publishable 金鑰加 Bearer）連 Supabase，只經 `Project Repository`（`server/rowsProjectRepository.ts`），RLS 限制；沒有使用 secret 金鑰。
- **權杖檢查**（`server/mcpAuth.ts`）：Supabase 的 OAuth 憑證是一般 Supabase JWT，**不支援 RFC 8707 resource indicators**，`aud` 只會是 `authenticated`，無法證明「發給這個 MCP 伺服器」。補強做法：(1) 每個請求都向 Supabase `GET /auth/v1/user` 解析使用者（驗簽章、到期、session 是否還在，撤銷授權後立刻失效）；(2) 憑證必須帶 `client_id` 宣告，網頁登入的憑證（沒有 `client_id`）一律拒絕。
- **本機開發需要 Supabase**：假雲端資料庫存在瀏覽器 `localStorage`，Node 端的 `/mcp` 讀不到，所以 `pnpm dev` 的 `/mcp` 要在 `.env.local` 設測試用 Supabase 專案（`VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`）；沒設時回 503。可選的 `MCP_PUBLIC_URL`：公開網址與函式看到的不同時使用（例如反向代理）。
- **給後續票的接縫**：新工具組寫成 `McpToolModule`（`server/mcpServer.ts`：`(server, scope) => void`，`scope` 有已驗證的 `userId`、`clientId` 與該使用者的雲端 `Project Repository`），加進 `DEFAULT_TOOL_MODULES` 即可。

**Supabase 設定（#316 完成後在測試專案做）**：Authentication → OAuth Server 啟用、開動態用戶端註冊；`authorization_url_path` 設為 `/consent`（單一路徑段，`./assets/` 相對路徑才解得到；Supabase 會在後面加 `?authorization_id=`）；Site URL 與 Redirect URLs 要包含預覽、正式與 `http://localhost:5173`（登入後要能回到帶 `?authorization_id=` 的同意頁網址，Redirect URL 的比對要允許後面的查詢字串，例如 `https://<網域>/consent**`）。

**需要真實 Supabase 才能確認的檢查清單**（2026-12-18 已在測試專案用 Claude Code 跑過：第 1、3、4、5、6、9 項通過，`PUT /auth/v1/user` 與 `/logout` 被 Supabase 以 403 拒絕；結果見 ADR-0013。第 2 項只試了 Claude Code，第 7、8 項與 `/api/account/delete`、別人專案的 `mcp_snapshot_add` 尚未在真實環境試）

1. 探索：`curl https://<網域或localhost:5173>/.well-known/oauth-protected-resource/mcp` 的 `authorization_servers` 指向 `https://<ref>.supabase.co/auth/v1`；該位址的 `/.well-known/oauth-authorization-server`（或 `openid-configuration`）有 `registration_endpoint`、`code_challenge_methods_supported` 含 `S256`。
2. 動態用戶端註冊：Claude Desktop／Claude Code 實際註冊得過（Supabase 曾有 `cursor://` 這類自訂 scheme 被拒的回報；https 與 `http://localhost` 應可）。
3. 完整流程：AI 加入 `/mcp` → 瀏覽器開同意頁 → 登入 → 允許 → 回到 AI → `tools/list` 與 `list_projects` 看到自己的雲端專案；用另一個帳號確認看不到別人的。
4. Supabase 是否忽略 `resource` 參數（我們依賴「一律帶 `client_id`」而不是 `aud`）；憑證裡是否真的有 `client_id` 宣告。
5. `/auth/v1/user` 是否接受 OAuth 發的憑證；若不接受，要改驗證方式（`server/mcpAuth.ts` 的 `UserResolver`）。
6. **撤銷授權後既有的存取憑證是否立刻失效**：`revokeGrant` 會刪該用戶端的 session；確認撤銷後用舊憑證打 `/mcp` 立刻得到 401。若 `/auth/v1/user` 仍接受，憑證會一直有效到過期（預設 1 小時），要改成另外檢查 session 或授權紀錄。
7. 刷新權杖與憑證到期：到期後 AI 應收到 401 並自行重新授權或刷新。
8. 預覽網址與正式網址的 `/mcp`、`/consent` 都有被 `vercel.json` 的 `rewrites` 導到正確的地方（Vercel 部署後才能確認；包含 `.well-known` 路徑）。
9. **資料庫安全（`supabase/migrations/20261218020000_mcp_security.sql`，ADR-0013）**：套用所有 migration 後，用 MCP 憑證（帶 `client_id`）直接對 PostgREST／Storage 試：`DELETE` 雲端專案列與 `project-assets` 物件必須被拒（網頁登入憑證則可以）；直接讀寫 `mcp_requests`、`mcp_undo_snapshots` 必須被拒；`rpc('mcp_take_request', {p_limit, p_window_seconds})` 與 `mcp_snapshot_*` 可用；對別人的專案 `mcp_snapshot_add` 失敗；`/api/account/delete`、`/api/ai` 用 MCP 憑證得到 403／401；`UPDATE` 仍可（MCP 工具需要）。單元測試只能驗證伺服器端的檢查與函式呼叫方式，SQL 與 RLS 本身只有真實 Supabase 能驗證。

### AI 設定 (Gemini API Key)

瀏覽器不直接連 Gemini，而是呼叫 App 自己的 AI 代理 `/api/ai`，由代理在伺服器端加上 Key 後轉送。

1. 把 `.env.example` 複製成 `.env.local`（已被 git 忽略），填入 `GEMINI_API_KEY=...`。**不可加 `VITE_` 前綴**，否則 Key 會被打包進前端。
2. 重新啟動 dev server（`pnpm dev` 或 `pnpm preview`），`/api/ai` 就能使用。沒有設定 Key 時，代理回傳 `no-key` 錯誤。

打開 AI 對話面板時，App 會呼叫 `GET /api/ai/status`（只回傳 `{ configured }`，不呼叫 Gemini、不回傳 Key）；尚未設定 Key 或找不到代理時，面板頂端直接顯示上述設定步驟。

請求與錯誤格式見 `src/ai/aiProxyContract.ts`；轉送邏輯在 `server/aiProxy.ts`（與平台無關，上線時由託管平台的 serverless function 包一層 `handleAiRequest`）。

### 部署到 Vercel

前端與 AI 代理一起部署：靜態檔來自 `pnpm build`（`dist/`），`/api/ai` 與 `/api/ai/status` 是 `api/ai/` 底下的 Vercel 伺服器函式，只是一層一般的網頁 `Request` → `Response` 處理函式（`server/aiFunction.ts` 包 `handleAiRequest`），不使用任何 Vercel 專屬套件。函式只用 `createSupabaseTokenVerifier` 驗證登入，**假登入的憑證在線上永遠不被接受**；沒設 Supabase 變數時一律回 401。

**伺服器函式要先打包（#340）**：Vercel 用純 Node 執行 `api/`，看不懂專案裡沒寫副檔名的 import、`import.meta.env` 與 JSON import（本機都靠 Vite）。所以 Vercel 的建置指令（`vercel.json` 的 `buildCommand`：`pnpm build && pnpm build:functions`）在前端建置後執行 `scripts/build-functions.mjs`，用 Vite 的 SSR 建置把每個函式打包成 `server/dist/*.mjs`（入口在 `server/entries/`，npm 套件不打包、由 Vercel 從 `node_modules` 追蹤），`api/*.ts` 只轉出打包結果。新增函式時：加入口檔、加進 `build-functions.mjs` 的 `input` 與 `server/vercelBundles.d.ts`，並在 `tests/vercelFunctions.test.ts` 加一個「純 Node 載入並回應」的檢查。`pnpm build` 本身不打包函式：E2E 用 `pnpm build --mode e2e`，參數只會傳給最後一個指令，所以前端建置必須是最後一個。

部署步驟：

1. Vercel 新增專案，匯入這個 repo，**Root Directory 設為 `apps/003-Creative-Neuro`**（Framework 會自動辨識為 Vite；`vercel.json` 已寫好建置指令與輸出資料夾）。
2. 在 Project Settings → Environment Variables 設定下表的變數，**Preview 與 Production 各填各的值**（變數名稱相同，值不同）。改了變數要重新部署才會生效。
3. Supabase（Authentication → URL Configuration）與 Google OAuth 的允許網址照「登入設定」第 3 點，只列固定網址、不用網域萬用字元。Production 追蹤 `main`，Preview 用 `003-Creative-Neuro` 分支的固定網址。
4. 部署後確認：能用 Google 登入、AI 對話有回應、DevTools Console 沒有 Content-Security-Policy 錯誤。

| 變數 | Preview | Production | 說明 |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | 測試用 Key | 正式 Key | 只有伺服器函式讀取，不加 `VITE_` 前綴 |
| `SUPABASE_SECRET_KEY` | 測試專案的 `sb_secret_...` | 正式專案的 `sb_secret_...` | 只給刪除帳號函式；伺服器端專用，絕不加 `VITE_`，勿勾選暴露給前端 |
| `VITE_SUPABASE_URL` | 測試用 Supabase 專案 | 正式 Supabase 專案 | 建置時打包進前端，**同時**給伺服器函式驗證登入用，兩邊一定連到同一個專案 |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | 測試用專案的 `sb_publishable_...` | 正式專案的 `sb_publishable_...` | 公開金鑰；絕不放 `sb_secret_...` |

Preview 只讀 Preview 的變數，所以不會連到正式 Supabase；請不要把 Production 的值勾選給 Preview 環境。

**安全標頭**（所有頁面）定義在 `server/securityHeaders.ts` 一處，`vercel.json` 照抄同一份（單元測試確認兩者相同），`pnpm preview` 也送出同樣的標頭：

- Content-Security-Policy：腳本只能來自自己（無 inline、無 eval）；連線只能到自己（`/api/*`）與 `https://*.supabase.co`（`vercel.json` 讀不到環境變數，所以標頭用網域萬用字元，涵蓋測試與正式專案；建置時再由 `server/viteCspMetaPlugin.ts` 加一個 CSP `<meta>`，把連線收窄到 `VITE_SUPABASE_URL` 的確切網域，瀏覽器會同時遵守標頭與 meta）；Web Worker 與錄音允許 `blob:`；圖片允許自己、`data:`、`blob:` 與 `https:`（可貼圖片網址）；樣式需要 `'unsafe-inline'`（Mermaid 文字編輯器 CodeMirror 會插入 `<style>`）；`object-src 'none'`、`base-uri 'self'`。
- `frame-ancestors 'none'`：不能被其他網站嵌入。
- `Strict-Transport-Security`（HSTS）、`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Permissions-Policy`（只開麥克風給自己）。
- Google 登入是整頁跳轉，不需要額外放行來源。若之後加了新的外部來源（字型、分析等），要同時改 `server/securityHeaders.ts` 與 `vercel.json`，並跑 E2E Step 120。

**本機驗證 CSP**：`pnpm build --mode e2e && pnpm preview`，在 Chrome 開 `http://localhost:4173`，用各功能時 Console 不應有 CSP 錯誤。E2E Step 120 會自動做這件事（以 http 載入、帶同一份標頭、偵測 `securitypolicyviolation`）。

---

## 🔮 未來展望 (Roadmap)

- **AI 即時語音共同繪圖**：整合 Gemini Multimodal Live API (WebSocket / WebRTC + VAD + Function Calling)，支援用語音邊對話、AI 邊在畫布上即時增刪與調整架構圖。
- **雲端互動分享**：支援一鍵產生互動式 Embed URL，便利嵌入 Obsidian、Notion 或投影片中展示。
- **桌面端原生應用**：透過 Tauri 2.0 封裝 macOS 全螢幕無干擾桌面版。
