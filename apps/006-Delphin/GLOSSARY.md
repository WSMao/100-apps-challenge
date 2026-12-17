# 006-Delphin

跨平台（macOS / iOS）無干擾英文語境查詞、本地 OCR 閱讀、自建詞庫與間歇性重複記憶學習系統。

## Language

### 查詞與字典（Lookup & Dictionary）

**Query**：
使用者送出以進行查詞或整句翻譯的原始英文單字、片語或句子。
_Avoid_：Search string、input text、keyword

**Lemma**：
英文單字去除詞形變化後的標準詞典原型（例如 `running` 或 `ran` 還原為 `run`），作為每張 **Flashcard** 的唯一識別主鍵。
_Avoid_：Root word、stem、base token

**Dictionary Entry**：
結構化的查詞結果，包含單字、**Lemma**、KK 音標、繁體中文詞性釋義、**Bilingual Example**、發音來源與資料來源層級。
_Avoid_：Word record、dict item、result payload

**Custom Entry**：
使用者在自建詞庫中手動建立的專有名詞、縮寫或個人片語詞條（含單詞／句、選填音標、解釋與例句），在查詞管線中具備最高優先比對權。
_Avoid_：Personal word、user note、custom card

**Bilingual Example**：
道地英文例句搭配對應的繁體中文翻譯與語音朗讀。
_Avoid_：Sample sentence、example pair

**Sentence Translation**：
當多字英文 **Query** 未命中 **Custom Entry** 時，產出的整句繁體中文翻譯結果。
_Avoid_：Passage lookup、full-text gloss

**Spelling Suggestion**：
當 **Query** 查無精確或詞形還原結果時，在「Did you mean...」下方提供的排序拼寫修正候選字。
_Avoid_：Autocorrect、typo fix

### 取詞與閱讀（Capture & Reading）

**Word Capture**：
不切換視窗、直接從任意應用程式擷取英文單字或反白段落與前後文句子的動作（透過 `Option` + Hover、反白 + `Option`、全域快捷鍵、Share Sheet 或剪貼簿）。
_Avoid_：Text scraping、selection grab

**Lookup Popup**：
在游標旁浮出、不搶奪焦點的輕量查詞卡片，採三段式固定排版（置頂標題與關閉鈕、中段可捲動釋義與例句、置底收錄列），可按 `Esc`、點擊外部或關閉鈕收起。
_Avoid_：Tooltip、popover modal、definition dialog

**OCR Text Reader**：
顯示螢幕框選區域經本地 OCR 辨識後文字的可移動浮動閱讀視窗，支援與一般文章相同的 `Option` + Hover 單字查詞與反白 + `Option` **Sentence Translation**。
_Avoid_：Screenshot overlay、OCR box

**App Blacklist**：
使用者於設定中指定的 macOS 應用程式清單；當焦點位於清單內的 App 時，自動停用懸停與選取 **Word Capture** 以避免干擾寫程式或編輯作業。
_Avoid_：Ignore list、excluded apps

### 記憶與複習（Memory & Review）

**Flashcard**：
以 **Lemma** 為唯一主鍵並跨裝置同步的學習卡片，整合釋義、例句、**Encounter Count**、累積的 **Context Entry** 與 FSRS 記憶狀態。
_Avoid_：Vocab card、study note、word item

**Context Entry**：
每次收錄單字時一併保存的原始閱讀句子、來源 App 或網址與擷取時間，重複遇到同一個 **Lemma** 時會持續累加於同一張 **Flashcard** 下。
_Avoid_：Source quote、clipping、snippet

**Encounter Count**：
學習者在不同閱讀情境中累計收錄或再次捕獲同一個 **Lemma** 的總次數。
_Avoid_：Lookup count、frequency、hit count

**Review Grade**：
複習時給予的 4 級 FSRS 回憶評分（`Again`、`Hard`、`Good`、`Easy`），用以排程下一次複習時間。
_Avoid_：Score、difficulty button、mastery level

**Due Queue**：
排程複習時間已到期（早於或等於當前時間）的待複習 **Flashcard** 排序清單。
_Avoid_：Study list、pending deck、review backlog

### 外觀風格（Appearance）

**Theme Preference**：
使用者的介面風格設定，可在 **Ocean Mist**（淺色）、**Midnight Ray**（暗黑）與 **System Auto**（跟隨系統深淺色）三者間切換。
_Avoid_：Color mode、skin、dark mode toggle
