# 005-Vriting

跨平台 AI 語音轉結構化文字工具，讓使用者在任何輸入情境下透過快捷鍵口述思緒，由多模態模型整理為結構化文字並自動貼入游標位置或留存於歷史紀錄。

## Language

**Dictation Session**：
從使用者觸發開始錄音到結束送出（或取消）為止的一次完整語音輸入生命週期，可依觸發快捷鍵以不同 Session Mode 執行。
_Avoid_：Recording、voice memo、capture

**Session Mode**：
決定 Dictation Session 處理語音意圖與輸出行為的三種模式：
- `Dictate`：保留原口述語言與中英夾雜，僅修正口誤與整理結構（不進行跨語言翻譯），結果經由 Target Insertion 輸出。
- `Translate`：將任何口述語言翻譯為指定的 Translation Target Language，結果經由 Target Insertion 輸出。
- `Ask AI`：將語音提問交由聯網 AI 回答，並於獨立的 Answer Panel 呈現（不觸發 Target Insertion）。
_Avoid_：Action type、workflow、mode switch

**Translation Target Language**：
專屬於 `Translate` Session Mode 的目標輸出語言設定（例如 `Traditional Chinese (Taiwan)`、`English`、`Japanese`），與 `Dictate` 模式的原語種保留互不干擾。
_Avoid_：Output language、global language

**Structured Output**：
經由多模態語言模型依 Session Mode（`Dictate` 整理或 `Translate` 翻譯）糾錯並收斂後產出的最終文字。
_Avoid_：Transcript、formatted text、polished text

**Prompt Preset**：
一組可自訂與儲存的背景提示詞設定，包含名稱與指示模型在 `Dictate` 模式如何整理語音內容的指令。
_Avoid_：System prompt、template、instruction

**Active Prompt**：
目前被選定、將於下一次 `Dictate` Dictation Session 結束時隨音訊一併送交模型的 Prompt Preset。
_Avoid_：Current prompt、selected template

**Pill Overlay**：
顯示於螢幕底部正中央、不搶奪目標視窗焦點的浮動膠囊狀態列，用於呈現錄音波形、確認／取消控制、依 Session Mode 顯示對應頂部條（Active Prompt 選單、Translation Target Language 選單或 Ask AI 標記）與處理狀態。
_Avoid_：Notch UI、floating bar、waveform popup

**Answer Panel**：
專屬於 `Ask AI` Session Mode 的獨立浮動回答視窗，用於呈現辨識出的語音提問與 Markdown 渲染後的 AI 回答，並提供單鍵複製。
_Avoid_：Chat popup、AI dialog、result window

**Target Insertion**：
在 `Dictate` 或 `Translate` Dictation Session 完成後，偵測當前前景視窗是否存在文字輸入焦點，並將 Structured Output 貼入游標處或退回寫入剪貼簿的行為。
_Avoid_：Auto-paste、cursor paste、injection

**Dictionary**：
使用者於本機維護的自訂專有名詞與詞彙對照庫，於所有 Session Mode 送出請求時注入上下文，以提升特定名詞的拼字與翻譯準確度。
_Avoid_：Glossary、lexicon、word list

**Dictionary Entry**：
Dictionary 中的單筆詞彙紀錄，包含必填詞彙、選填的唸法提示或指定譯法，以及來源標記（手動新增或自動收錄）。
_Avoid_：Term、word item、custom rule

**History Entry**：
每次送出 Dictation Session 後自動保存於本機的紀錄項目，附帶 Session Mode 標記；成功時保存 Structured Output（或 `Ask AI` 的提問與回答），若 Gemini API 請求失敗則保留原始音訊以供播放與重試，重試成功後即以回傳結果取代。
_Avoid_：Log、note、dictation record
