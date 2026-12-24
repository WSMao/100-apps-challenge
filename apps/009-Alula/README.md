# <img src="public/logo.svg" alt="alula" height="56">

> 在瀏覽器裡拉鋁擠型：點兩下畫出型材，自動接上連接件，直接得到裁切清單。可讀寫 MayCAD `.scene`。

![工作台範例](docs/screenshots/06-workbench-iso.jpg)

## 核心痛點與特色
1. **MayCAD 只有 Windows**：alula 是純網頁，資料留在本機。
2. **老用戶不用重學**：拉型材、拉伸、藍色連接帶、接點編輯、右鍵選單沿用 MayCAD 的做法。
3. **新手看得懂**：狀態列永遠寫下一步，吸附理由直接標在游標旁。

## 使用者指南
1. 左欄挑截面（20 / 30 / 40 / 45 系列）。
2. 在地面或型材面點一下當起點，移動滑鼠決定方向，再點一下；或打長度按 Enter。
3. 右欄調整長度、加端蓋／腳件／角碼／板材；`K` 更換接點的連接件。
4. 「BOM」分頁匯出 CSV / JSON。

快捷鍵與滑鼠、觸控板操作見 [UX_SPEC.md](docs/UX_SPEC.md)。

## 開發者指南

### 技術棧
TypeScript、React、Vite、Three.js、Zustand、Vitest、Playwright。

### 架構
分層與資料模型見 [ARCHITECTURE.md](docs/ARCHITECTURE.md)，`.scene` 格式見 [SCENE_FORMAT.md](docs/SCENE_FORMAT.md)。

### 開始
需要 Node 22+ 與 pnpm。

```bash
pnpm install && pnpm start
```

```bash
pnpm test              # 單元測試
pnpm test:e2e          # 瀏覽器測試（首次先跑 pnpm exec playwright install chromium webkit）
pnpm build             # 型別檢查 + 正式建置
pnpm fixtures:fetch    # 下載未入版控的 .scene 樣本
pnpm scene info <file.scene>
```

MayCAD、MayTec 為其所有者的商標。本專案為獨立實作，不含任何官方模型或素材。
