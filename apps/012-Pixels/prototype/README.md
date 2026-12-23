# 012-Pixels 原型（可拋棄）

追蹤 Issue：#384。要回答的問題：Tauri 和 Flutter 哪個能做好「全域快捷鍵 → 覆蓋視窗 → 拖曳選區 → 結果」？定案後整個資料夾刪除。

## 執行

```bash
# Tauri（需要 Node、pnpm、Rust）
cd tauri && pnpm install && pnpm dev

# Flutter（需要 Flutter SDK）
cd flutter && flutter run -d macos    # Windows: -d windows
```

耗時要用正式版量測，除錯版不準：`pnpm build`、`flutter build macos|windows`。

快捷鍵：macOS `Cmd+Shift+2`，Windows `Ctrl+Shift+2`。`Esc` 取消。兩個原型不要同時執行，快捷鍵相同。

## Windows 建置 Tauri 版

### 1. 安裝工具（只需一次）

在 PowerShell 執行：

```powershell
winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install -e --id Rustlang.Rustup
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Git.Git
```

第一行安裝 C++ 建置工具，約 3 到 6 GB，要等一陣子。全部裝完後**關掉 PowerShell 重開**，再執行：

```powershell
rustup default stable-msvc
corepack enable
```

WebView2 已內建於 Windows 10 和 11，不用另外安裝。

### 2. 取得程式碼並建置

```powershell
git clone https://github.com/WSMao/100-apps-challenge.git
cd 100-apps-challenge
git switch "chore/012-Pixels/#384-stack-prototype"
cd apps/012-Pixels/prototype/tauri
pnpm install
pnpm tauri build --bundles nsis
```

第一次建置約 5 到 10 分鐘。完成後直接執行：

```powershell
.\src-tauri\target\release\pixels-proto.exe
```

或安裝 `src-tauri\target\release\bundle\nsis\` 裡的安裝檔。執行後圖示會出現在右下角系統匣（可能收在 `^` 裡）。

### 3. Windows 要特別注意

- 快捷鍵是 `Ctrl+Shift+2`。如果沒反應，可能被其他程式佔用，把那個程式關掉再試。
- 有外接螢幕時，把筆電和外接螢幕設成**不同的縮放比例**（設定 → 系統 → 顯示器 → 縮放，例如 150% 和 100%），兩個螢幕都截一次，看選區對不對得上。
- 防毒軟體或 SmartScreen 跳警告時，選「其他資訊 → 仍要執行」。

## 驗收清單（兩個版本各做一次）

| 項目 | Tauri | Flutter |
| :--- | :--- | :--- |
| 首次授權螢幕錄製後可截圖（macOS） | | |
| 快捷鍵到覆蓋視窗出現的毫秒數 | | |
| 覆蓋視窗蓋住選單列／工作列 | | |
| 覆蓋畫面與原畫面對齊，沒有位移或模糊 | | |
| 截出的範圍和選的一致 | | |
| 在全螢幕 App 上按快捷鍵可用 | | |
| 游標在第二螢幕時截第二螢幕 | | 不支援 |
| 平時不在 Dock；開編輯器後可用 Cmd+Tab／Alt+Tab | | |
| 關閉編輯器後仍常駐選單列／系統匣 | | |

## 已知差異

- Flutter 版只截主螢幕：`screen_capturer` 套件在 macOS 呼叫系統 `screencapture` 指令，Windows 原生碼只抓主螢幕。
- Flutter 版固定使用舊版 `window_manager`、`tray_manager`、`hotkey_manager`、`screen_retriever`；它們的新版剛改寫底層，API 不相容。
- Tauri 版介面用純 HTML，沒有 React；這不影響要驗證的項目。
