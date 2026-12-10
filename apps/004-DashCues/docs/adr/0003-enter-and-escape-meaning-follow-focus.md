# 選單面板的 Enter 依焦點決定意義，Esc 只清輸入或關閉

在搜尋框內按 Enter 一律是把輸入確定成關鍵字 chip；在列表中按 Enter 一律是選取那一筆（App 加 App chip、tab 加 Sheet chip、內容項目展開預覽）。Esc 有未確定文字時只清掉文字，否則關閉面板，即使已有 chip；刪 chip 一律用 Backspace，且只在輸入框為空時作用。

否決過「輸入文字自動選中第一個 App，Enter 直接選它」，因為想把文字轉成關鍵字時就需要另一個鍵，規則會隨輸入內容改變而難以預期。也否決過「有 chip 時 Esc 不關閉」，因為 Esc 若偶爾關、偶爾不關，使用者無法形成肌肉記憶；退格有 Backspace 負責。代價是有 chip 時誤按 Esc 會關閉面板，但面板每次開啟都是空白，重來成本很低。

## Consequences

- 規格敘述曾出現矛盾（故事 23 與 Implementation Decisions），已在 Spec #201 留言以此決策為準。
- ⌘C、⌘P 等帶修飾鍵的組合不走同一條按鍵路徑，需要另行處理。
