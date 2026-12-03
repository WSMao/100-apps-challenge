---
name: pr-feedback
description: "處理人工 PR Review 回饋的迴圈流程：每收到一筆回饋即執行 4 類 Triage 分類、坦誠評估、Interview 釐清與 PRD/PR/Issue 歸屬建議，直到開發者選擇「請提供 call to action 進一步確認」或「沒問題，直接做」後再確認動工或直接執行。"
disable-model-invocation: true
---

# PR Feedback

在修改任何程式碼或開立 Issue 之前，透過「逐筆迴圈對齊 → 依指示提供詳細 Call to Action 確認或直接動工」的方式，將開發者的 PR Review 回饋轉化為明確可執行的計畫，同時確保為執行計畫「擬定待辦清單」讓開發者能審核完成進度。

## 運作模式：逐筆迴圈（Iterative Loop）

開發者可能會在多輪對話中陸續提出單筆或多筆 feedback。**每當開發者提出新的 feedback，即針對該筆回饋執行一次「第一階段：單筆對齊迴圈（步驟 1～4）」**。

每輪第一階段分析結束時，最後一句必須向開發者提問：
> 「請問這些方向有沒有問題？有其他 feedback 請直接提出，如果沒有其他 feedback，請說『請提供 call to action 進一步確認』或者『沒問題，直接做』。」

依開發者回覆決定下一步（未獲指示前不得自行修改程式碼或異動 Issue）：
1. **繼續提供 feedback**：開發者直接提出新的 feedback 或修正意見 → 再次執行「第一階段：單筆對齊迴圈」。
2. **「請提供 call to action 進一步確認」（或「請提供 call to action」）**：代表 feedback 結束，且開發者希望先 double check 具體執行細節 → 進入「第二階段：路線 A（提供詳細 Call to Action）」，待開發者確認同意後再動工。
3. **「沒問題，直接做」（或「直接做」）**：代表 feedback 結束，且開發者已清楚要做什麼 → 進入「第二階段：路線 B（直接動工）」，跳過 Call to Action 總表直接執行。

---

## 第一階段：單筆對齊迴圈（每收到新 feedback 執行一次）

### 1. 逐條盤點、再分類（Triage）與坦誠評估
- 對照目前分支／PR 變更（`gh pr view --json body` 解析 `Closes #...` 關聯票或 `git diff`，因目標為 App 分支時 GitHub `closingIssuesReferences` 會是空的）、PR 關聯的 Spec Issue 及其全部 `sub_issues`（含 `open` 與 `closed`，可用 `gh api repos/<owner>/<repo>/issues/<spec>/sub_issues` 查詢）、`apps/<id>-<app-name>/docs/PRD.md` 與現有 Open Issues（`gh issue list --state open --label "app-<NNN>"`）。
- 無論回饋本身好壞或有無盲點，皆需**坦誠給出技術與設計評估**（指出優點、潛在風險、矛盾或替代方案），不得盲目附和。
- 將回饋歸類為以下 4 類之一：
  1. **既有範圍微調 / Bug 修正**：與現行實作直接相關的小修（如換 Icon、樣式微調、既有功能瑕疵）。
  2. **既有規格衝突 / 修訂**：與現行 `PRD.md` 邏輯衝突或需調整邊界（標出具體章節與原條文）。
  3. **新增或刪除需求**：全新功能需求，或明確要移除／延後至下一階段的項目。
  4. **待釐清問題（Ambiguity）**：實作方向或體驗尚有多種選擇，需先確認設計取捨。

### 2. 透過 Interview 釐清方向
- 若回饋方向不夠具體、存在 UX／架構取捨，或屬於上述第 4 類「待釐清問題」，主動發起互動式 Interview（適時使用 `ask_question` 選擇題加速對齊），確認開發者意圖後再定案。

### 3. 判斷問題大小、PR / Issue 歸屬與待辦清單紀錄位置
若開發者有交代待辦任務，除了評估專案文件異動（步驟 4），**必須同時記錄到待辦清單（GitHub Issues）**。針對該筆回饋，明確判斷問題等級與歸屬，並與開發者確認應記錄到哪裡：

1. **納入當前 PR 解決，於現有關聯 Issue 追蹤**：
   - 適合問題簡單或直接屬於既有 Issue 範圍內的微調／修正／需求補充。
   - **優先比對最細粒度的 sub-issue**：若存在 Spec Issue，先從其 `sub_issues` 中尋找語意最精準的票，而非直接全塞進頂層 Spec Issue。
   - **Closed sub-issue 處理原則與即時狀態檢查**：
     - **每次新增 Comment 當下都必須即時確認 Issue 狀態**（`gh issue view <number> --json state`），不得沿用前面步驟的查詢結果。
     - 若最合適的 sub-issue 屬於「當前 PR 範疇（例如列於本 PR 的 `Closes #...` 清單內）」但目前狀態為 `closed`，可直接將其 **Reopen** 並新增追蹤 Comment；**凡是對任何 `closed` Issue 新增待辦 Comment，都必須一併將該 Issue Reopen**，避免遺漏檢查。若是更早期已合併結案 PR 的歷史舊票，則不建議 Reopen，改開新 sub-issue。
     - **Reopen 的 Issue Status 規則**：若已收到馬上執行的指示（「沒問題，直接做」或「同意執行」），則將原生 Issue Status（透過 GitHub GraphQL `setIssueStatus` 與 `repository.planningStatuses`）改為 **`In progress`**；反之（僅先記錄待辦、尚未動工）則改為 **`Todo`**。
   - **多候選選單確認**：若同時有多個合適的候選 Issues，使用 `ask_question` 列出候選清單（含編號、標題、`open`/`closed` 狀態與建議項）供開發者選擇。
   - 記錄位置：在確認後的對應 Issue 下，依「待辦紀錄 Comment 格式」新增 Comment 繼續追蹤。
2. **納入當前 PR 解決，但另開新 Issue 追蹤**：
   - 與開發者確認後，打算在這個 PR 內解決但希望獨立開立 Issue 追蹤。
   - 記錄位置：新開一個 Issue（依 `docs/agents/issue-tracker.md` 標記 `app-<NNN>` 與 `triage: ready-for-agent`）並關聯到這個 PR；若目前有一個 **Spec Issue** 在管理所有 sub-issues，則將新 Issue 以 **sub-issue** 加入該 Spec Issue。
3. **不在此 PR 內解決，另開新 Issue 追蹤（延後 / Backlog）**：
   - 改動較大、屬獨立新需求或確定延後處理。
   - 記錄位置：另開新 Issue 追蹤；同時判斷該任務**是否與此 PR 實作內容相關聯**：
     - **與此 PR 實作內容相關聯**：必須在適合的當前 PR 關聯 Issue 下新增 Comment（使用 `另開 Issue 追蹤 #<number>` 格式），標示已另開 Issue 並說明要解決什麼問題。
     - **與此 PR 實作內容無關**：無需在當前 PR 關聯 Issue 留言紀錄。

#### 待辦紀錄 Comment 格式規範
在現有關聯 Issue 下新增追蹤 Comment 時，**按照待辦類型**以「`- [ ] <分類類型>`」作為開頭，底下用**縮排 list（4 空白）**呈現一條條細項；細項盡可能以「**動詞**」開頭，告知要做什麼並提及原因，精簡但不失細節：

- **有新功能或要刪除功能時**：
  ```markdown
  - [ ] 需求異動：
      - 新增 xxx 功能（原因）
      - 刪除 xxx（原因）
  ```
  或聚焦單一新功能時：
  ```markdown
  - [ ] 新增 xxx 功能：
      - 把 xxx
      - 要 xxx
  ```
- **屬於當前需求，僅提供更多細節或更具體要求**：
  ```markdown
  - [ ] 待調整：
      - 調整 xxx 改為 ...
  ```
- **實作背離現有需求，有 Bugs 要修正**：
  ```markdown
  - [ ] 待修正：
      - 修正 xxx 問題
  ```
- **不在此 PR 內解決、另開 Issue 追蹤且與此 PR 實作相關聯時**：
  ```markdown
  - [ ] 另開 Issue 追蹤 #<number>
      - 待解決 xxx
      - 待解決 xxx
  ```

### 4. 評估專案文件是否需要異動
先參考 `/project-docs` skill 了解專案文件架構，盤點該筆回饋需要參考或異動的專案文件（不僅限於 `docs/PRD.md`，亦可能包含 `GLOSSARY.md` 領域術語或 `ADR` 架構決策紀錄等），並給出單筆結論：
- **邏輯衝突或既有規格修訂**：列出具體要修改的文件與章節、原條文與建議修正內容。
- **新增或刪除需求（`docs/PRD.md`）**：可使用 `/to-prd` skill 將內容新增或整合至 PRD，明確列出即將針對哪些 User Story 進行新增、刪除、調整或修正。撰寫時保持每條 User Story 小而聚焦於使用者價值，避免寫入負向「不要什麼」的條文，除非明確指定寫入禁止的條文。
- **術語或架構決策異動**：評估是否需同步更新 `GLOSSARY.md`（新增／修正領域名詞定義）或新增／修訂 `ADR`。
- **微小調整**：先自行判斷（通常僅需修程式碼、不必增補文件），並向開發者確認是否需要補記。

### 5. 確認開發者下一步
除非有明確表示「無需詢問、確認，請直接做」 或相關語意，每輪結束時簡短確認該筆結論，並在回覆的**最後一句**固定詢問開發者：
> 「請問這些方向有沒有問題？有其他 feedback 請直接提出，如果沒有其他 feedback，請說『請提供 call to action 進一步確認』或者『沒問題，直接做』。」

---

## 第二階段：Call to Action 確認或直接動工（收到結束選項後執行）

當開發者不再提出新 feedback，並選擇以下任一路線時執行：

### 路線 A：「請提供 call to action 進一步確認」
適用於開發者看完第一階段分析後覺得尚有模糊處、想進一步 double check 具體執行內容。此時**不得立即改碼或異動 Issue**，必須先將前面各輪討論過的所有項目整理成一份**詳細、具體的 Call to Action 執行待辦總表**：
1. **準備執行（當前 PR 分支）**：具體列出將修改的檔案與程式碼改動細節、專案文件異動（`PRD.md`、`GLOSSARY.md`、`ADR` 等具體章節／條文）、待辦清單更新（於現有關聯 Issue 新增的分類 Comment 內容，或納入此 PR 並關聯 PR／Spec sub-issue 的新開 Issue）與測試驗證範圍。
2. **延後追蹤（另開新 Issue / Backlog）**：具體列出不在此 PR 解決的新建 GitHub Issues（新建時須參考 `/to-spec` skill 與 `docs/agents/issue-tracker.md`）、是否與本 PR 實作相關而須於關聯 Issue 留下 `另開 Issue 追蹤 #<number>` Comment，以及專案文件待辦紀錄。

#### 路線 A 執行後確認開發者下一步
提出 Call to action 後，在回覆的**最後一句**固定詢問開發者：
> 「請問開發者檢視總表後是否『同意執行』？或針對 『Call to action 提問、修正』或者『回到提供 feedbacks 階段』？」

**等待開發者檢視總表並明確回覆同意後** 才進入「正式執行」。


### 路線 B：「沒問題，直接做」
適用於開發者已完全清楚第一階段分析的執行方向。跳過 Call to Action 總表確認，**直接進入「正式執行」**。

### 正式執行
依確認後的方向修改程式碼、更新專案文件、開立 Issue、於對應 Issue 留下待辦 Comment（`gh issue comment`）並提交驗證。
