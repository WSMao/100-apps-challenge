# Finwell

> 打開就看到今天花了多少，兩三下記完一筆的本機記帳 App。

## 核心痛點與特色

1. **記帳太多步驟**：中間按鈕直接開記帳畫面，類別、金額、帳戶都在同一頁，內建四則運算鍵盤。
2. **看不出每天花在哪**：首頁點日期看當日明細，全螢幕月曆標出每天的收支金額。
3. **信用卡帳期難追**：依結帳日與繳款日計算本期消費。
4. **資料在自己手上**：只存在裝置本機，不需帳號、不連網。

## 使用者指南

| 操作 | 方式 |
| :--- | :--- |
| 記一筆 | 首頁點中間的 ＋ |
| 範本快捷、轉帳、收入 | 長按中間按鈕 |
| 回首頁 | 其他分頁點中間按鈕 |
| 連續記帳 | 長按鍵盤右下角的 ✓ |
| 換月、換週 | 在月曆上左右滑動 |
| 收合月曆 | 點或拖月曆下方的把手 |
| 全螢幕月曆（每日收支） | 首頁右上角展開鈕 |
| 查看、複製、編輯、刪除紀錄 | 點紀錄開明細卡片（左滑也可刪除） |
| 房租、訂閱自動記帳 | 設定 → 週期收支 |
| 台股買賣、持股與損益 | 帳戶分頁的「股票持股」（平均成本，淨資產暫以持股成本計） |

## Mac 版

側邊欄切換紀錄、帳戶、專案、報表。按 ⌘N 記一筆：游標在金額 (可輸入算式)，Tab 換欄位，方向鍵換選項，Return 儲存，Esc 取消。

紀錄表格點欄位標題排序，可依期間、帳戶、類別、專案篩選，並搜尋名稱、商家、備註。

## 開發者指南

### 技術棧
- SwiftUI、Swift Charts、Observation（iOS 17+、macOS 14+）
- `LedgerCore`：不依賴 UI 的 Swift package（金額鍵盤、帳務計算、信用卡帳期、週期收支、JSON 存檔）

### 架構概要
```text
Finwell/Views      iPhone 畫面
FinwellMac         Mac 畫面
      ▲
Finwell/AppModel   狀態與存檔時機
      ▲
LedgerCore       純邏輯與本機 JSON 存檔（iOS / macOS 皆可測試）
```

### 本機開發
需要 Xcode 16 以上。

```bash
open apps/013-Finwell/Finwell.xcodeproj                 # 選 iPhone 模擬器後執行
swift test --package-path apps/013-Finwell/LedgerCore # 核心單元測試
# Mac 版：在 Xcode 選 FinwellMac scheme，目的地選 My Mac
```

安裝到實機時，在 Signing & Capabilities 選擇自己的 Team。

### 尚未支援
iPad 版面、iCloud 同步、多幣別、分期、發票載具、匯入匯出。
