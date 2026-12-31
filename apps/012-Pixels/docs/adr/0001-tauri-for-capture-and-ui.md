# 0001. 用 Tauri 2 + React 開發，截圖由 Rust 負責

Status: accepted

Pixels 要在 macOS 和 Windows 上常駐，按下快捷鍵就要立刻凍結畫面。我們選用 Tauri 2：截圖、全域快捷鍵、覆蓋視窗由 Rust 處理，編輯器與標註介面用 React + TypeScript 寫。決定性的理由是截圖速度：同一套「快捷鍵 → 覆蓋視窗 → 選區」原型在 macOS（Apple Silicon、正式版建置）上，Tauri 從按下快捷鍵到畫面凍結約 103 ms，Flutter 約 747 ms，後者會明顯感覺到停頓（見 #384）。

## Considered Options

- **Flutter**：慢在截圖本身（671 ms）。`screen_capturer` 套件在 macOS 是另外執行系統的 `screencapture` 指令，存成 PNG 再讀回解碼；它也只能截主螢幕。要改善只能自己寫 Swift 和 C++ 原生截圖，等於放棄 Flutter 的便利。視窗、系統匣、快捷鍵套件的新版剛大改，API 不相容。
- **Electron**：全程 TypeScript，但每個 App 內附整份 Chromium 與 Node.js，安裝檔通常超過 100 MB，常駐時記憶體用量也高，不適合一直在背景待命的工具。

## Consequences

- 截圖像素留在 Rust 端，以二進位傳給網頁端，不轉成 PNG 或 base64，這是快的原因，之後不要改成走檔案或字串。
- 兩個平台的網頁引擎不同（macOS 是 WebKit，Windows 是 WebView2），畫布、字型、輸入法要兩邊都測。
- 未簽章的 macOS 版在 App 換位置或重新建置後，可能要重新授權螢幕錄製。
- Windows 的實機表現尚未驗證，追蹤於 #384。
