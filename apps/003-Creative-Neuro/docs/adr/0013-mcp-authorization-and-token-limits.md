# 0013. MCP 的授權：Supabase OAuth 伺服器、`client_id` 憑證在資料庫就不能刪除、限流與復原用資料庫函式

Status: accepted（Epic 05 #250，程式碼審查後補上）

外部 AI（例如 Claude Desktop）透過遠端 MCP（`/mcp`）操作使用者的**雲端專案**（`Project Location` 為雲端）。這份 ADR 記錄「它怎麼取得授權」以及「拿到授權的憑證最多能做什麼」。沿用 ADR-0010（`Project Repository`）、ADR-0011（以使用者身分、不用 secret 金鑰、降低綁定）、ADR-0012（額度）。

1. **授權伺服器是 Supabase Auth 內建的 OAuth 2.1 伺服器**（動態用戶端註冊、PKCE），Neuro 不自己發憑證。`/mcp` 只是「資源伺服器」：未授權回 401 與 `WWW-Authenticate`，指向 `/.well-known/oauth-protected-resource`，其中的 `authorization_servers` 是 Supabase。
2. **憑證是一般的 Supabase `authenticated` JWT，加上 `client_id` 宣告；Supabase 不支援 RFC 8707 resource indicators**，所以憑證無法證明「發給這個 MCP 伺服器」。補強：(a) 每個請求都向 Supabase `GET /auth/v1/user` 解析使用者（驗簽章、到期、session 是否還在）；(b) 憑證必須帶 `client_id`，沒有的（網頁登入的憑證）一律拒絕，避免拿網頁憑證冒用。
3. **同意頁是 App 本身**（路徑 `/consent`，網址帶 `?authorization_id=`，不論路徑都會顯示；未登入先登入，再回到同一個授權要求）。「已授權的應用程式」（設定視窗）可以列出與撤銷（`revokeGrant`）。
4. **帶 `client_id` 的憑證不能刪除東西（資料庫層強制）**。因為它只是一般的 `authenticated` 憑證，外部 AI 可以繞過 MCP 工具、直接呼叫 PostgREST 或 Storage。MCP 工具刻意沒有不可復原的工具（#315 §5），所以資料庫也要擋：以 `RESTRICTIVE` 的 RLS 政策，當 `auth.jwt() ->> 'client_id'` 有值時，拒絕 `DELETE` 雲端專案列，以及拒絕 `DELETE` 儲存桶 `project-assets` 的物件（`supabase/migrations/20261218020000_mcp_security.sql`；Supabase 專屬的 `auth.jwt()` 與 `storage` 只放在這個檔案）。伺服器端同理：`/api/account/delete` 與 AI 代理 `/api/ai` 都拒絕帶 `client_id` 的憑證（刪除帳號不可復原；AI 代理會花使用者的額度），邏輯在 `server/tokenClaims.ts`。
5. **限流與復原的資料表對使用者憑證關閉，只能經 SECURITY DEFINER 函式**。這兩張表（`mcp_requests`、`mcp_undo_snapshots`）以前是「擁有者可讀寫」，但憑證在外部 AI 手上，它可以刪掉自己的請求紀錄繞過限流，或偽造復原快照。現在 `authenticated` 對兩張表沒有任何權限；伺服器呼叫 `mcp_take_request`（計數、記錄、回傳是否允許）與 `mcp_snapshot_add / latest / set_version / remove / clear`，函式以 `auth.uid()` 決定擁有者（不接受使用者 id 參數），設定 `search_path`，`add` 會檢查專案屬於呼叫者。仍然不用 secret 金鑰。伺服器經同一個接縫（`server/supabaseRpc.ts`）呼叫，測試用只有 `rpc` 的小型假資料庫（`tests/helpers/fakeSupabaseRpc.ts`）。
6. **復原快照仍要驗證**：外部 AI 還是可以自己呼叫 `mcp_snapshot_add` 寫入任意內容，所以復原時先檢查快照是合法的專案紀錄，並且一律存回「要求復原的那個專案」（強制 id、位置為雲端），否則拒絕並清掉快照。這不是新的權限：該憑證本來就能更新自己的專案列。
7. **限流涵蓋每一個 MCP 工具**（含 `list_projects`、`get_project`、`get_link`）。`list_projects` 只讀列的輪廓（名稱與 Page 清單），不載入整個專案。截圖有張數、位元組、**解碼後像素**（由圖片標頭讀出）與 SVG 大小上限（`server/mcpPreviewLimits.ts` 一處）。
8. **`choose_target` 不改變使用者看到的 Page**：只驗證並回傳 id，AI 在之後的呼叫自己帶 `pageId`（有輪詢，會改 `activePageId` 會讓開著的分頁跳頁）。

**考慮過的做法**：
- 只靠 MCP 工具不提供刪除：不夠，憑證可以直接打 PostgREST。
- 另外用一個 secret 金鑰的伺服器代理所有資料存取：違反 ADR-0011 第 2、5 點（不用 secret 金鑰繞過 RLS），不採用。
- 改用 RLS 政策擋掉 `mcp_requests` 的刪除但保留插入：仍能偽造別人以外的自己的紀錄、也無法擋住「少插入」（只呼叫工具前先刪），不如函式。
- 限制可授權的用戶端（允許清單）：目前不做，**可能是日後的一步**（例如只允許已知的 Claude Desktop／Claude Code）；現在任何動態註冊的用戶端，在使用者按下「允許」後都可用。

**取捨與已知缺口**：
- 帶 `client_id` 的憑證仍可 `UPDATE` 自己專案列與覆寫 Storage 物件（MCP 工具本來就要寫）；覆寫沒有復原保護（只有經 MCP 工具的批次有）。要防的是「不可復原的刪除」，不是「錯誤的修改」。
- Supabase Auth 自己的使用者端點：`GET /auth/v1/user` 接受 OAuth 憑證（`/mcp` 靠它驗證），但修改使用者（`PUT /auth/v1/user`）與登出其他裝置（`/logout?scope=others`）由 Supabase 拒絕（403 `OAuth client access tokens are not allowed to access this endpoint`），所以外部 AI 不能改信箱、密碼或登出使用者。
- 規則依賴 `client_id` 宣告確實存在於 OAuth 憑證；若 Supabase 將來改名，政策會變成「全部允許」。檢查清單第 4 點要在真實專案確認，且 `/mcp` 本身也要求該宣告。

**在真實測試專案驗證的結果（2026-12-18，Claude Code 與臨時註冊的用戶端各授權一次）**：
1. ✅ 憑證帶 `client_id`，`aud` 為 `authenticated`。
2. ✅ MCP 憑證直接 `DELETE` 自己的 `projects` 列與 `project-assets` 物件：不報錯但刪除 0 筆，資料仍在；`INSERT`／`UPDATE` 與上傳可以（工具需要）。
3. ✅ MCP 憑證直接讀、刪、寫 `mcp_requests`、`mcp_undo_snapshots`：`42501 permission denied`；`mcp_take_request`、`mcp_snapshot_latest` 可用。
4. ✅ `/auth/v1/user` 接受 OAuth 憑證；在設定裡撤銷授權後，外部 AI 的下一次呼叫立刻失敗，重新授權後恢復。
5. ✅ Claude Code 動態註冊、`/consent` 同意頁、登入後回到同意頁都正常。
6. ✅ `PUT /auth/v1/user`、`/logout?scope=others` 403；`/api/ai` 401。

**尚未驗證**：Claude Desktop 等其他用戶端；對別人的專案 `mcp_snapshot_add` 失敗（只有單元測試）；`/api/account/delete` 用 MCP 憑證得到 403（只有單元測試，不在真實帳號上試）；憑證到期與刷新；正式網址的 `vercel.json` rewrites 與 resvg／字型在 Vercel 上的執行。
