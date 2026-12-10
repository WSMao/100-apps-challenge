# 005-Vriting

跨平台 AI 語音轉結構化文字工具，讓使用者在任何輸入情境下透過快捷鍵口述思緒，由多模態模型整理為結構化文字並自動貼入游標位置或留存於歷史紀錄。

## Language

**Dictation Session**：
從使用者觸發開始錄音到結束送出（或取消）為止的一次完整語音輸入生命週期。
_Avoid_：Recording、voice memo、capture

**Structured Output**：
經由多模態語言模型糾錯並依指定提示詞收斂後產出的最終結構化文字。
_Avoid_：Transcript、formatted text、polished text

**Prompt Preset**：
一組可自訂與儲存的背景提示詞設定，包含名稱與指示模型如何整理語音內容的指令。
_Avoid_：System prompt、template、instruction

**Active Prompt**：
目前被選定、將於下一次 Dictation Session 結束時隨音訊一併送交模型的 Prompt Preset。
_Avoid_：Current prompt、selected template

**Pill Overlay**：
顯示於螢幕底部正中央、不搶奪目標視窗焦點的浮動膠囊狀態列，用於呈現錄音波形、快速切換 Active Prompt 與顯示處理狀態。
_Avoid_：Notch UI、floating bar、waveform popup

**Target Insertion**：
在 Dictation Session 完成後，偵測當前前景視窗是否存在文字輸入焦點，並將 Structured Output 貼入游標處或退回寫入剪貼簿的行為。
_Avoid_：Auto-paste、cursor paste、injection

**History Entry**：
每次送出 Dictation Session 後自動保存於本機的紀錄項目；成功時保存 Structured Output，若 Gemini API 請求失敗則保留原始音訊以供播放與重試，重試成功後即以回傳的 Structured Output 取代。
_Avoid_：Log、note、dictation record
