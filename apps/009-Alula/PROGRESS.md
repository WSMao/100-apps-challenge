# PROGRESS

## 決策
- 名稱 `009-Alula`（顯示為 alula；原暫名 Alu-Frame）。Logo 由程式產生：`public/logo.svg`、`public/favicon.svg`（`python3 scripts/logo.py`；橫式：擠出 35、墨黑；小圖示：擠出 18、墨黑、槽口為橫式約 1.35 倍。設計稿 `docs/design/alula-design.html`）。舊格式 `alu-frame` 仍可讀。
- 分支：`base` → `009-Alula` → `feat/009-Alula/mvp`（沒有開 GitHub issue，故分支名無 `#<issue>`）。未推送。
- 直接開發（任務明確要求自主執行），未走 grill → PRD → tickets。

## 階段
- [x] Phase 1 調研與規格
- [x] Phase 2 `.scene`：20/20 樣本解析成功、零警告
- [x] Phase 3 編輯器 MVP
- [x] Phase 4 測試與截圖自檢
- [x] Phase 5 驗收報告：docs/ACCEPTANCE_REPORT.md

## 坑
- `.scene` 的 `length` 才是局部 X、`width` 是局部 Z。用正方形樣本測不出來。
- 自動暫存的延遲寫入需要在 `pagehide` 補寫。
- Playwright 的 `expect.poll` 在 reload 後、狀態尚未掛上時要先 `waitForFunction`。
- WebKit 無頭曾出現一次 WebGL context lost（未重現）。

## BLOCKED
- B 站快捷鍵整理文（驗證碼，不繞過）、部分論壇附件（403，需登入）。
- 加密版 `.scene`：沒有樣本，不內建金鑰，只留可插拔解碼介面。
- MayCAD 實機開啟驗證：手邊沒有 MayCAD。

## 下一步
等人工試用回饋（見驗收報告的試用清單）。
