# Hule 胡了

> 打開瀏覽器就能打的台灣 16 張麻將：單機練功、朋友開桌、從零學規則。

## 核心痛點與特色

1. **免安裝、免註冊、只算分數**：沒有遊戲幣與儲值。
2. **看得懂為什麼**：練習模式不限時間，提示會列出進張機率、可能台數與放槍風險。
3. **邊玩邊學**：闖關式規則教學與猜聽牌小遊戲。

## 目前狀態

開發中：可跟三家電腦（新手、一般、高手三級）打含花牌的牌局，支援吃、碰、明槓、暗槓、加槓與搶槓，自摸與放槍胡、過水、一炮多響、宣告聽牌，以及流局與連莊；胡牌後依台數表結算，列出每一項台數與四家分數增減。產品規格見 [docs/PRD.md](docs/PRD.md)。

## 開始使用

需要 Node 26 與 pnpm 9，在 `apps/011-Hule` 內執行：

```sh
pnpm install
pnpm dev          # http://localhost:5111
pnpm test         # 單元與元件測試
pnpm test:e2e     # 真實瀏覽器測試（桌機與手機橫向）
pnpm typecheck
pnpm build
```

連接埠可用環境變數調整，例如 `HULE_WEB_PORT=5200 pnpm dev`。網址加上 `?seed=11` 可重現同一局，`?delay=0` 取消電腦出牌停頓，`?level=easy|normal|hard` 指定電腦難度，`?multiWin=0` 關閉一炮多響，`?base=100&perTai=20` 調整底與每台分，`?flowers=own` 改為只算正花與圈風門風。

## 程式結構

| 目錄 | 內容 |
|---|---|
| `src/engine` | 規則引擎（不依賴瀏覽器）：`createGame` → `applyAction` → `viewFor` |
| `src/ai` | 電腦對手：座位可見狀態 + 難度 → 一個合法動作 |
| `src/session` | 介面與牌局之間的接口；目前是單機實作 |
| `src/ui` | 牌桌畫面與原創牌面 |
