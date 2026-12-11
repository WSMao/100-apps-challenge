# ADR 0002: iOS Keyboard Extension 背景麥克風待命、ACK Watchdog 與自動跳回策略

- **Status**: Accepted（Phase 2 本機開發版；Release 上架前須檢視第 3 項）
- **Date**: 2026-12-12
- **App**: `005-Vriting`

## Context

在 iOS 平台上，使用者期待透過 `VritingKeyboard` 在任意第三方 App 內達成「不離開當前輸入畫面」的單次點擊開始／再點一次停止並自動插入 **Structured Output** 體驗，但面臨兩項平台系統限制：
1. **Keyboard Extension 權限與記憶體沙盒**：`UIInputViewController` 無法直接啟動麥克風錄音（`AVAudioSession` / `AVAudioEngine`），且受限於 ~40–60 MB 記憶體上限。此外，使用者若從多工將 `VritingiOS` Host App 強制滑掉（`SIGKILL`），App Group 內的最後心跳紀錄在過期前（35 秒）無法主動清除，容易導致鍵盤誤判 Host App 仍在背景而卡住無反應。
2. **沒有公開的自動返回上一個 App API**：當 Keyboard Extension 透過 `vriting://dictate` 喚醒 Host App 啟動背景麥克風後，Apple 未提供任何公開 API 讓第三方 App 程式化切回先前任意呼叫它的 App（App Store Review Guidelines 2.5.1 亦禁止使用 Private API）。

## Decisions

### 1. Background Audio Standby（背景音訊待命）與雙向指令
- `VritingiOS` 宣告 `UIBackgroundModes = audio`，並於首次前景開啟（或首次 `vriting://dictate` 喚起）時啟動待命中的 `AVAudioEngine`（搭配 `CaptureGate` 在未錄音時丟棄所有音訊緩衝以維持零記憶體增長，並採用 `.mixWithOthers` 避免中斷背景音樂／Podcast）。
- 啟用待命並維持 10 秒心跳寫入 App Group（閒置 10 分鐘自動休眠）後，後續由 `VritingKeyboard` 發出的 `startDictation` / `stopDictation` / `cancelDictation` 皆透過 App Group + Darwin Notification 在背景完成，網路上傳以 `UIApplication.beginBackgroundTask` 保護，全程留在原 App 內插入。
- 監聽 `UIApplication.willTerminateNotification`，於正常終止時主動停用待命並清除心跳紀錄。

### 2. 鍵盤端 0.7 秒 ACK Watchdog 自動 Fallback
- `KeyboardHandoffCoordinator` 在送出遠端指令時啟動 0.7 秒 ACK Watchdog（`commandAckTimeoutNanoseconds = 700_000_000`）。
- 若 Host App 仍存活並於 0.7 秒內更新狀態，則取消 Watchdog 並留在原 App；若逾時無回應（代表 Host App 已被系統回收或手動強制關閉），立即清除過期指令與心跳，並自動改以 `vriting://dictate` 喚醒 Host App（停止／取消無回應時則復原回冷狀態提示重新激活），避免卡住 35 秒。

### 3. `PreviousAppReturning` 協定接縫與 `#if DEBUG` 本機自動跳回嘗試
- 在 `CoreKit` 抽離零 UIKit 相依的 `PreviousAppReturning` 協定（預設 `NoOpPreviousAppReturner`），讓 `VritingiOSAppModel` 在 `vriting://dictate` 完成背景待命與開始錄音後執行跳回嘗試。
- **僅於 `#if DEBUG` 本機測試組態**實作 `IOSPreviousAppReturner`，透過 Objective-C runtime 安全讀取系統導覽動作（`_systemNavigationAction` / `sendResponseForDestination:`）嘗試觸發左上角系統返回；**Release 組態（`#else`）一律直接回傳 `false`** 不含任何 Private API 呼叫，確保滿足 App Store 審查要求。
- 當 `returnToPreviousApp()` 回傳 `false`（包含 Release 或新版 iOS 系統封鎖）時，在 `DictationHUDView` 顯示醒目橫幅引導使用者點擊左上角系統返回鍵回到原 App。

## Consequences

- **優點**：本機開發／個人實機測試時可即時體驗「喚醒待命後自動跳回」與「強制關閉 Host App 後 0.7 秒內自動重開」；Release 組態保持 100% 公開 API 合規。
- **後續演進（Phase 3 / 公開上架）**：若需在完全符合 App Store 規範的前提下免去每次暖機跳轉，將於未來以公開的 **Picture-in-Picture (PiP)** 背景保活機制取代 `#if DEBUG` 自動返回實驗，並徹底移除 `IOSPreviousAppReturner` 中的 runtime 導覽嘗試。
