# 012-Pixels 原型（可拋棄）

要回答的問題：Tauri 和 Flutter 哪個能做好「全域快捷鍵 → 覆蓋視窗 → 拖曳選區 → 結果」？定案後整個資料夾刪除。

## 執行

```bash
# Tauri（需要 Node、pnpm、Rust）
cd tauri && pnpm install && pnpm dev

# Flutter（需要 Flutter SDK）
cd flutter && flutter run -d macos    # Windows: -d windows
```

耗時要用正式版量測，除錯版不準：`pnpm build`、`flutter build macos|windows`。

快捷鍵：macOS `Cmd+Shift+2`，Windows `Ctrl+Shift+2`。`Esc` 取消。兩個原型不要同時執行，快捷鍵相同。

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
