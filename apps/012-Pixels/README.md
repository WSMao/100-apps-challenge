# Pixels

> 常駐選單列或系統匣的截圖工具，讓 macOS 與 Windows 用同一套方式截圖與標註。

[![Status](https://img.shields.io/badge/Status-In%20Progress-yellow.svg)]()
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-blue.svg)]()

---

## 核心痛點與特色 (Why this App?)

1. **系統截圖幾乎不能標註**：Pixels 截完直接進編輯器。
2. **兩個平台兩套操作**：macOS 與 Windows 使用一致的快捷鍵位置與介面。
3. **資料只在本機**：不需要帳號，不連網。

目前可用的功能是範圍、視窗、全螢幕截圖、在編輯器畫箭頭、直線、矩形、畫筆、螢光筆、文字與編號、加馬賽克與模糊、裁切，並複製或存成 PNG／JPG、用分頁管理多張截圖，以及像素尺、量角器、十字準星；完整規劃見 [PRD](docs/PRD.md)。

---

## 使用者指南 (User Guide)

### 安裝與放行安全警告
第一版沒有程式簽章與公證，首次開啟時系統會擋下。只放行從本專案 GitHub 取得或自己建置的檔案。

- **macOS（Gatekeeper）**：把 `Pixels.app` 拖到「應用程式」並開啟一次，出現警告後按「完成」；再到「系統設定 > 隱私權與安全性」最下方按「強制打開」。
- **Windows（SmartScreen）**：執行安裝檔，在「Windows 已保護您的電腦」畫面按「其他資訊」，再按「仍要執行」。

### 快速開始
1. 啟動 App。它只出現在 macOS 選單列或 Windows 系統匣，沒有主視窗。
2. 按 `Cmd+Shift+4`（Windows 為 `Ctrl+Shift+4`），或從圖示選單選「範圍截圖」。
3. 對著十字參考線與放大鏡拖曳選取範圍，放開後編輯器開啟並顯示截圖。方向鍵一次微調 1 個影像像素（拖曳前移動起點，拖曳中移動終點）；按 `Esc` 取消。
   - 選取中按 `Space` 切換成視窗截圖：游標下的視窗會框出，點一下截下該視窗；再按 `Space` 切回。
   - `Cmd+Shift+3`（Windows 為 `Ctrl+Shift+3`）直接截下游標所在的整個螢幕。兩者也在圖示選單裡。
4. 在編輯器上方選「箭頭」「直線」「矩形」「畫筆」或「螢光筆」後拖曳繪製。用「選取」點標註可移動、拖曳控制點調整大小、改顏色與粗細，按 `Delete` 或 `Backspace` 刪除。
   - 「文字」：點一下輸入，`Enter` 完成、`Shift+Enter` 換行、`Esc` 放棄；點兩下既有文字可修改內容。用「字級」或拖曳控制點改大小。
   - 「編號」：每點一下放一個遞增的編號；刪除中間的號碼，後面的自動補位。大小同樣由「字級」決定。
   - 「馬賽克」「模糊」：拖曳框出要遮住的範圍；之後仍可移動、調整大小、用「強度」改格子大小或刪除。複製與存檔出去的圖片只留下每格的平均色，無法還原。它遮住的是畫在它之前的內容，之後畫的標註會在上面。
   - 「裁切」：拖曳框出要保留的範圍，放開即裁切；完全在範圍外的標註會移除，跨邊界的被裁掉。復原即可取回。
5. 復原 `Cmd+Z`、重做 `Cmd+Shift+Z`（Windows 為 `Ctrl+Z`、`Ctrl+Y`）。
6. 按「複製」把含標註的圖放進剪貼簿；「存檔」直接存到系統圖片資料夾內的 `Pixels` 資料夾，檔名如 `Pixels_2026-01-05_09-07-03_1.png`，不會覆蓋舊檔（資料夾、檔名規則與預設格式可在「設定」修改）；「另存新檔」自選位置與檔名。「格式」可選 PNG 或 JPG。
7. 每張截圖各開一個分頁，各有自己的復原紀錄；分頁名稱後的「•」表示尚未存檔。按「×」關閉分頁，未存檔時會先詢問。
8. 關閉編輯器只是隱藏，從圖示選單的「開啟編輯器」可以叫回來；「結束」才會離開 App，若還有未存檔的分頁會先提醒。分頁只保留到結束 App 為止。

### 設定
從圖示選單選「設定…」，在編輯器視窗中開啟。
- **快捷鍵**：範圍、視窗、全螢幕截圖與三個量測小工具都可自訂（點欄位後按下新組合，`Esc` 放棄）。註冊失敗會標示在該列。
- **截圖去向的修飾鍵**：複製與顯示工具列各選一個（預設 `Ctrl`、`Option`／`Alt`）；與截圖快捷鍵重疊時會提示。去向功能本身尚未完成。
- **語言**：介面有繁體中文與英文。預設跟隨系統語言（任何中文地區都顯示繁體中文，其他語言顯示英文），也可手動指定，切換立即生效。
- **其他**：預設存檔位置、檔名規則、預設格式、開機時自動啟動。編輯器會記住上次使用的顏色、粗細與字級。

設定存在 App 設定資料夾的 `settings.json`（macOS 為 `~/Library/Application Support/dev.wsmao.pixels/`，Windows 為 `%APPDATA%\dev.wsmao.pixels\`）。

### 量測小工具
從圖示選單選擇，游標所在的螢幕會凍結後顯示工具，按 `Esc` 關閉。長度與座標以截圖影像的像素為單位。
- **像素尺**：拖曳尺身移動，拖曳兩端改變長度與角度；按住 `Shift` 拖曳端點會吸附到每 45 度。顯示長度、寬、高與傾斜角。
- **量角器**：拖曳頂點與兩臂端點，顯示兩臂夾角（0 到 180 度）。
- **十字準星**：橫跨整個螢幕的水平與垂直線跟著游標，顯示游標座標。

### macOS 首次使用
- 第一次截圖時，若尚未授權，編輯器會顯示引導與「打開系統設定」按鈕。在「系統設定 > 隱私權與安全性 > 螢幕錄製」允許 Pixels，再重新啟動 App。
- 系統內建的截圖快捷鍵會搶走 Pixels 的快捷鍵。到「系統設定 > 鍵盤 > 鍵盤快速鍵… > 截圖」取消勾選使用 `Cmd+Shift+3`、`Cmd+Shift+4` 的項目（含多按 `Ctrl` 的版本）。
- 更新 App 後若只截得到桌布，在「螢幕錄製」清單移除 Pixels 再重新允許。

---

## 開發者指南 (Developer Guide)

### 技術棧 (Tech Stack)
- **殼層與截圖**：Tauri 2、Rust、xcap（理由見 [ADR 0001](docs/adr/0001-tauri-for-capture-and-ui.md)）
- **介面**：React 19、TypeScript、Vite
- **測試**：Vitest、Testing Library（jsdom）、`cargo test`

### 架構概要 (Architecture Overview)

```text
src/                      網頁端
  editor/                 編輯器視窗；tabs.ts 是分頁狀態的純函式
  overlay/                覆蓋視窗；selection.ts 換算畫面座標與影像像素
  ui/Magnifier.tsx        可重用的像素放大鏡
  tools/                  覆蓋視窗上的設計小工具；geometry.ts 是量測的純函式
  settings/               設定檔預設值與快捷鍵判斷（純函式）、設定對話框
  annotation/             標註文件（純邏輯，測試切入點 1）
    document.ts           公開介面
    shapes.ts             各類標註的差異
    geometry.ts           點選判定用的距離計算
    redaction.ts          馬賽克與模糊的像素處理
    canvas.ts             合成使用的 Canvas 2D（測試可替換）
  output/                 檔名產生器 fileName.ts 與輸出預設值 settings.ts
  i18n/                   介面字串（zh-TW.json、en.json）與 useT
  ipc/pixels.ts           唯一呼叫 Rust 的模組（測試切入點 3）
  test/fakePixels.ts      元件測試用的假呼叫層
src-tauri/src/
  capture/                截圖服務與 ScreenSource 介面（測試切入點 2）
  capture/xcap_source.rs  作業系統實作
  inbox.rs                等著進編輯器的圖片，以及結束是否會遺失資料
  output.rs               PNG／JPG 編碼與寫檔
  shell/                  選單列圖示、全域快捷鍵、視窗生命週期
  i18n.rs                 選單文字，讀同一份字串表
  settings.rs             讀寫 settings.json
  shortcuts.rs            快捷鍵與動作的對應、逐一註冊
  commands.rs             網頁端可呼叫的指令
```

兩個視窗在啟動時就建立並隱藏。截圖時 Rust 凍結游標所在螢幕，覆蓋視窗畫好畫面後才顯示；選取結果以影像像素回傳，由 Rust 裁切。像素以二進位傳輸：寬、高各 4 bytes（little-endian），後接原始 RGBA；複製與存檔的請求在前面再加上 JSON 長度（4 bytes）與目標設定的 JSON。

### 把圖片放進編輯器

文件存在編輯器的網頁端；編輯器視窗從啟動起就在執行，隱藏時也能接收圖片，每張各開一個分頁。
- Rust 端：`shell::editor::add_image(app, image)`。它不顯示視窗，需要時另呼叫 `shell::windows::show_editor(app)`。
- 編輯器內（貼上、拖放）：`setTabs((now) => openTab(now, createDocument(image)))`。

### 標註文件

文件是不可變的值，一張圖片一份。編輯器、白板、輸出都只透過 `annotation/document.ts` 使用它：

- `createDocument(base)`、`apply(document, command)`、`undo`、`redo`：每個指令（`add`、`move`、`resize`、`restyle`、`delete`、`crop`）是一個復原步驟；沒有任何改變時回傳原物件。復原堆疊在文件裡，分頁之間互不影響。
- 另有 `retext` 指令修改文字內容。編號不存數字，顯示的值由清單順序算出（`markerNumber`）。
- 拖曳中的預覽是「套用但不保留」，放開時才保留結果。
- 馬賽克與模糊只記範圍（兩個對角）與強度（`style.strength`），`composite` 時依清單順序讀取下方像素再取每格平均（模糊另在格子間內插），底圖不變。
- 裁切範圍是 `crop`（整數影像像素），標註座標仍以底圖為準。`composite` 畫完全部內容後才裁切，所以任何種類的標註（含日後的疊圖）都一起被裁掉；畫布左上角對應的影像座標由 `frameOf(document)` 取得。
- `composite(document)`：用 Canvas 2D 回傳畫好所有標註的新點陣圖（測試以 `useCanvasFactory` 換成 `@napi-rs/canvas`）。畫面顯示與輸出用同一份結果；控制點由編輯器另外畫，不會進入輸出。
- `markSaved(document, written)`、`isSaved(document)`：內容與最後寫進檔案的版本相同時才算已存檔（復原回該版本也算）。
- `annotationAt`、`handlesOf`：點選與控制點。座標與粗細一律是影像像素。

擴充方式：新的標註種類在 `NewAnnotation` 聯集加一員，並在 `shapes.ts` 加一個項目（含裁切時判斷去留用的 `bounds`）；新的文件屬性加進 `Content` 與新指令，即自動支援復原。

### 介面字串

畫面上的文字一律不寫死在元件或 Rust 裡。新增一個字串：

1. 在 `src/i18n/zh-TW.json` 與 `src/i18n/en.json` 用同一個鍵各加一行（缺一邊無法通過型別檢查與測試）。
2. 元件內 `const t = useT();`，再寫 `t('some.key')`；變數用 `{name}` 佔位，以 `t('some.key', { name })` 帶入。

需要先存起來、稍後顯示的訊息，存 `Message`（`['some.key', 參數]`），顯示時 `t(...message)`，切換語言才會跟著換。新增選單列項目：在 `src-tauri/src/i18n.rs` 的 `TRAY_ITEMS` 加一列（id、鍵），並在 `shell/tray.rs` 處理該 id。新增視窗若不讀寫設定，呼叫 `useFollowLanguage(api)` 跟隨語言。元件測試的系統語言預設為 `zh-TW`，可用 `test/language.ts` 的 `systemLanguage('en-US')` 改變。

### 本機開發與建置 (Getting Started)

需要 Node 22 以上、pnpm 9、Rust stable；Windows 另需 WebView2 與 MSVC Build Tools。以下指令在 `apps/012-Pixels/` 執行。

```bash
pnpm install
pnpm dev          # 開發模式
pnpm test         # Vitest + cargo test
pnpm test:unit    # 只跑網頁端測試
pnpm test:rust    # 只跑 Rust 測試（需先 pnpm install）
pnpm build        # 打包 .app 或 Windows 安裝檔
pnpm icons        # 從 docs/design/icons 的向量檔重新輸出圖示
```

打包結果在 `src-tauri/target/release/bundle/`：macOS 為 `macos/Pixels.app`，Windows 為 `nsis/` 內的安裝檔。安裝檔只能在 Windows 上建置。

在 `pnpm dev` 下，macOS 的螢幕錄製權限記在啟動它的終端機上。

### 端對端測試（僅 Windows）

`e2e/region-capture.e2e.ts` 以 `tauri-driver` 操作實際建置的 App：按 `Ctrl+Shift+4`、在覆蓋畫面拖曳選區、確認編輯器收到圖片、按「存檔」並確認檔案存在（測試結束後刪除）。macOS 沒有 WebDriver 可用，改以下方清單手動驗收。

準備一次即可：

```powershell
cargo install tauri-driver --locked
cargo install --git https://github.com/chippers/msedgedriver-tool
msedgedriver-tool   # 在目前資料夾下載符合 WebView2 版本的 msedgedriver.exe，請放進 PATH
```

在 `apps/012-Pixels/` 執行（先結束正在執行的 Pixels，以免快捷鍵被占用；測試沿用本機的 Pixels 設定，範圍截圖快捷鍵需為預設值）：

```powershell
pnpm install
pnpm build:e2e
pnpm test:e2e
```

`build:e2e` 開啟 `e2e` 這個 Cargo feature：螢幕換成固定的 800×600 合成畫面，並多一個觸發範圍截圖的指令；正式建置不含這兩者。若環境收不到模擬按鍵，設定 `PIXELS_E2E_TRIGGER=command` 改用該指令（此時不驗證快捷鍵本身）。

CI 工作流程草稿在 [docs/ci/windows-e2e.yml](docs/ci/windows-e2e.yml)，需複製到儲存庫根目錄的 `.github/workflows/` 才會執行。

### macOS 手動驗收清單

- [ ] 螢幕錄製授權：未授權時顯示引導，授權並重新啟動後可截圖
- [ ] 覆蓋畫面蓋過選單列、Dock 與全螢幕 App
- [ ] Dock 與 Cmd+Tab：常駐時不出現，編輯器開啟時出現、關閉後消失
- [ ] 多螢幕混合縮放：凍結游標所在螢幕，選取範圍與輸出一致
- [ ] 系統分享選單與 AirDrop 能送出目前的圖片（分享功能完成後驗收）
- [ ] 系統截圖快捷鍵衝突時顯示引導，停用後快捷鍵可用（引導完成後驗收）
- [ ] 按住 `Ctrl` 完成截圖不會跳出右鍵選單

### 手動驗收清單

自動測試不涵蓋作業系統行為，以下需在實機確認：

- [ ] 啟動後只有選單列或系統匣圖示，不在 Dock、Cmd+Tab 或工作列
- [ ] 選單有「範圍截圖」「視窗截圖」「全螢幕截圖」「像素尺」「量角器」「十字準星」「開啟編輯器」「結束」，且各自有作用
- [ ] `Space` 在範圍與視窗截圖間切換；游標移到各種視窗上框線貼合視窗（Retina、非主螢幕皆然），重疊處框出最上層者
- [ ] 視窗截圖不會框到選單列、Dock（工作列）、通知或看不見的系統視窗
- [ ] 視窗被部分遮住時，截到的是畫面上所見內容（含遮住它的部分）；超出螢幕的部分會裁掉
- [ ] 加入視窗清單後，按下快捷鍵到覆蓋畫面出現仍無明顯延遲
- [ ] `Cmd+Shift+3`（`Ctrl+Shift+3`）截下游標所在螢幕並開啟編輯器，畫面中沒有殘留的選單
- [ ] 圖示在淺色與深色選單列都看得清楚
- [ ] 快捷鍵凍結游標所在螢幕，覆蓋畫面蓋過選單列、Dock（工作列）與全螢幕 App
- [ ] 編輯器顯示的圖片與選取範圍一致，Retina 與混合縮放的多螢幕皆然
- [ ] 覆蓋畫面上第一次按下就能拖曳；`Esc` 可取消
- [ ] 畫面一凍結，不移動滑鼠就看得到游標處的十字線與放大鏡（副螢幕、混合縮放亦然）
- [ ] 放大鏡像素清晰不糊、格線對齊像素，靠近右緣與下緣時翻到另一側；十字線在深淺背景都看得見
- [ ] 方向鍵微調可用，放開滑鼠後截出的寬高與畫面顯示的數字相同
- [ ] 編輯器開啟時出現在 Dock 與 Cmd+Tab（工作列與 Alt+Tab），關閉後消失，再開時圖片還在
- [ ] 編輯器可畫箭頭、直線、矩形，並可選取、移動、調整大小、改色與粗細、刪除
- [ ] 畫筆與螢光筆快速拖曳時線條跟手、不掉點；螢光筆蓋住的文字仍看得清楚
- [ ] 文字框出現在點擊處，字型與大小和完成後的結果一致（中文、多行、縮小顯示的大圖皆然），點工具列或畫面別處即完成
- [ ] 用注音、拼音輸入法打字時，選字的 `Enter` 與 `Esc` 不會結束或放棄文字框
- [ ] 文字框內的 `Cmd+Z`、`Cmd+C`、`Cmd+V`（Windows `Ctrl`）與 `Delete` 只作用在文字上
- [ ] 編號數字在圓內置中，各種顏色都看得清楚
- [ ] `Cmd+Z` / `Cmd+Shift+Z`（Windows `Ctrl+Z` / `Ctrl+Y`）在 App 內復原與重做，不被系統選單攔截
- [ ] 全螢幕大小的 Retina 截圖上拖曳長箭頭與大矩形仍然順暢
- [ ] macOS 未授權螢幕錄製時，快捷鍵與選單截圖都不出現覆蓋畫面，改顯示引導
- [ ] 引導的「打開系統設定」開到「螢幕錄製」頁，清單中有 Pixels
- [ ] 授權並重新啟動後可正常截圖，不再出現引導
- [ ] Windows 截圖不出現權限引導
- [ ] Windows：以上全部（尚未在實機驗證）
- [ ] 三個量測小工具出現在游標所在的螢幕，蓋過選單列與 Dock（工作列），工具第一次按下就能拖曳
- [ ] 不先點擊畫面，直接按 `Esc` 就能關閉小工具；關閉後範圍截圖照常運作
- [ ] 像素尺對齊已知寬高的元素時讀數正確，Retina 與混合縮放的多螢幕皆然
- [ ] 十字準星不需按鍵即跟隨游標，靠近螢幕右緣與下緣時座標文字仍看得到
- [ ] 「複製」後貼到其他 App（例如預覽程式、聊天軟體），圖片含標註、顏色正確
- [ ] 「存檔」在圖片資料夾的 `Pixels` 內產生 PNG 與 JPG，可正常開啟；連按兩次產生兩個不同的檔案
- [ ] 「另存新檔」開啟系統對話框並帶入預設檔名，可改位置與檔名、切換 PNG／JPG；按取消後仍顯示「未存檔」
- [ ] 全螢幕大小的 Retina 截圖存檔與複製時介面不凍結
- [ ] 連續截圖，每張各開一個分頁並切到最新的；編輯器關閉時截圖，打開後先前的分頁仍在
- [ ] 分頁很多時可橫向捲動，畫布不被擠出視窗
- [ ] 文字輸入中按截圖快捷鍵，已輸入的文字留在原分頁
- [ ] 關閉未存檔分頁的詢問框在淺色與深色下清楚可讀，`Esc` 可取消
- [ ] 有未存檔分頁時從選單「結束」（編輯器開著或隱藏皆然）：編輯器跳到前面詢問；取消後 App 照常運作，確認後結束
- [ ] 全部已存檔或沒有分頁時，選單「結束」直接離開
- [ ] macOS：編輯器開著時按 `Cmd+Q` 或選應用程式選單「結束 Pixels」，同樣先詢問；「編輯」選單的剪下、複製、貼上仍可用
- [ ] 馬賽克與模糊蓋住全螢幕 Retina 截圖上的文字：預覽、貼上與存出的檔案一致且無法辨讀（macOS 與 Windows）
- [ ] 在全螢幕大小的 Retina 截圖上拖曳大範圍馬賽克與模糊仍然順暢
- [ ] 裁切拖曳時出現虛線框，放開後畫面縮成該範圍；之後的繪圖、選取控制點與文字框都對準游標，復原後回到原圖
- [ ] 圖示選單的「設定…」開啟設定對話框；結束重開後設定仍在
- [ ] 自訂快捷鍵（含量測小工具）後立即生效，舊的失效；錄製中按現有快捷鍵不會觸發截圖
- [ ] Windows：綁定已被其他程式佔用的快捷鍵時，該列顯示註冊失敗
- [ ] macOS 系統截圖快捷鍵開啟時顯示圖文引導，「打開鍵盤快速鍵設定」開到鍵盤快速鍵頁面；關閉後切回 App 引導消失
- [ ] 「選擇資料夾…」開啟系統對話框，取消時不改變設定
- [ ] 系統語言為繁體中文與英文時，啟動後的選單與畫面各為對應語言（macOS 與 Windows）
- [ ] 在設定切換語言後，選單列（系統匣）選單、編輯器、覆蓋畫面與量測小工具立即改用該語言；重新啟動後維持
- [ ] 英文介面下工具列、設定對話框與量測讀數沒有截斷或爆版
- [ ] macOS 編輯器開啟時，App 選單的「結束」隨語言切換，`Cmd+Q` 在有未存檔圖片時仍會詢問
- [ ] macOS 打包後，系統的另存新檔與選擇資料夾對話框使用系統語言
- [ ] 勾選「開機時自動啟動」後重新登入，App 有啟動；取消後不再啟動
