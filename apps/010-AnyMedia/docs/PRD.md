# AnyMedia (010) — Product Requirement Document (PRD)

## Vision

一個自己掌控的媒體下載工具：貼上網址、挑出想要的部分、存到自己的電腦，不受數量與畫質限制。第一階段處理影片，之後延伸到音樂與照片。

## Problem Statement

市面上的下載工具常限制下載數量、畫質等功能。想保留影片中的幾個片段時，又得先下載整支，再另外用剪輯軟體裁切。

## Solution

在 macOS 本機執行的網頁工具。貼上網址後直接預覽，在時間軸上標記一段或多段，選擇畫質與輸出方式後下載。下載與處理都使用自己的電腦和網路，沒有營運費用，也不需要帳號。

## User Stories

### Phase 1: MVP（影片下載與多段剪輯）

#### 貼上網址與預覽
1. [ ] As a user, I want to paste a YouTube URL and see its title, thumbnail and duration, so that I can confirm it is the video I want
2. [ ] As a user, I want to paste an XVideos URL and get the same information, so that I can use one tool for both sites
3. [ ] As a user, I want to preview the video inside the app, so that I can find the parts I want
4. [ ] As a user, I want to try URLs from other sites and be told clearly when one is not supported, so that I am not left waiting
5. [ ] As a user, I want a clear message when a video needs login, is unavailable or is DRM-protected, so that I know why it cannot be downloaded

#### 多段剪輯
1. [ ] As a user, I want to mark a start and end point on the timeline, so that I can pick a segment while watching
2. [ ] As a user, I want to add several segments from one video, so that I get all the parts I care about in one go
3. [ ] As a user, I want to type how many seconds to take off the start and the end, so that I can set exact boundaries
4. [ ] As a user, I want to edit, reorder and delete segments before downloading, so that I can fix mistakes
5. [ ] As a user, I want to be stopped from creating a segment that ends before it starts or exceeds the video length, so that a download does not fail later
6. [ ] As a user, I want to cut on the timeline with keyboard shortcuts and have the rest close up, so that editing is as quick as in an editing app
7. [ ] As a user, I want the picture to follow my mouse over the timeline and cuts to land there, so that I find the right moment without clicking first
8. [ ] As a user, I want to undo and redo every cut, so that I can try things freely

#### 下載與輸出
1. [ ] As a user, I want to download the whole video without marking segments, so that simple downloads stay simple
2. [ ] As a user, I want the highest available quality by default and a choice of lower ones, so that I decide the trade-off between quality and size
3. [ ] As a user, I want the result as an MP4 file, so that it plays on my devices
4. [ ] As a user, I want multiple segments merged into one file by default, so that I get a finished clip
5. [ ] As a user, I want the option of one file per segment, so that I can use the segments separately
6. [ ] As a user, I want cuts at exactly the times I set by default, so that no wanted moment is lost
7. [ ] As a user, I want a fast mode that skips re-encoding, so that I can trade a few seconds of accuracy for speed
8. [ ] As a user, I want to see progress and cancel a running download, so that I stay in control
9. [ ] As a user, I want to start any number of downloads and have them queued, so that there is no count limit
10. [ ] As a user, I want a failed download to show its reason and offer a retry, so that I can recover
11. [ ] As a user, I want to leave the sound out, so that I get a silent video when I need one

#### 檔案、紀錄與設定
1. [ ] As a user, I want to choose the output folder, so that files land where I expect
2. [ ] As a user, I want existing files never to be overwritten silently, so that I do not lose earlier downloads
3. [ ] As a user, I want a download history that survives restarts, so that I can find past files and their source URLs
4. [ ] As a user, I want my settings remembered, so that I do not set them again

#### 安裝與維護
1. [ ] As a user, I want the app to tell me when yt-dlp or ffmpeg is missing and how to install it, so that I can get started
2. [ ] As a user, I want to see the yt-dlp version and how to update it, so that I can recover when a site changes
3. [ ] As a user, I want the local service reachable only from my own computer, so that nobody else can use it to download or read my files

### Phase 2: 音樂與照片（Planned）

#### 音樂
1. [ ] As a user, I want to download only the audio of a video, or of selected segments, so that I can keep music without the picture

#### 照片
1. [ ] As a user, I want to download images from a page URL at original resolution, so that I am not limited to previews

## Implementation Decisions

- **Platform**：macOS 上的本機網頁應用。前端 React + TypeScript，本機服務 Node.js。
- **引擎**：以外部工具 `yt-dlp`（解析與下載）和 `ffmpeg`（裁切、合併、轉檔）完成，不自行實作各網站的串流解析。
- **模組職責**：
  - 來源解析：由網址取得影片資訊、可用畫質與可預覽的來源。
  - 片段模型：管理片段的起訖時間、順序與驗證規則，為不依賴介面與外部工具的純邏輯。
  - 下載工作：管理佇列、進度、取消、重試，以及每個工作的裁切模式與輸出方式。
  - 儲存：紀錄與設定存成本機檔案。
- **預覽**：網站允許內嵌時使用其內嵌播放器；不行時由本機服務轉送串流。
- **裁切模式**：精準模式重新編碼切點（預設）；快速模式不重新編碼，起訖點可能偏移數秒。
- **安全性**：服務只監聽本機介面，並拒絕其他網站來源的請求；網址與檔名不得經由 shell 字串組合傳給外部工具；輸出路徑限制在使用者指定的資料夾內。
- **維護性**：`yt-dlp` 可獨立更新，不需要改動應用程式。

## Testing Decisions

- 只測試公開介面可觀察的行為，不依賴內部實作。
- **主要測試接縫**：本機服務的 API。`yt-dlp`、`ffmpeg`、網路與時間屬於系統外部邊界，可用替身取代，藉此驗證解析、佇列、進度、取消、重試、錯誤訊息與紀錄。
- **片段模型**：以單元測試驗證時間解析與邊界規則。
- **裁切結果**：用本機產生的短影片跑真實 `ffmpeg`，檢查輸出長度與段數。
- **介面**：以 Playwright 在真實瀏覽器走「貼網址 → 標多段 → 下載」流程，並確認 Console 零錯誤。
- **真實網站**：YouTube 與 XVideos 會隨時間改變，列為手動驗收項目，不放入自動測試。
- **既有參考**：倉庫中的 Web 應用使用 Vitest 與 Playwright，沿用相同工具。

## Out of Scope

- 廣告、營利、公開部署、多使用者與帳號系統。
- DRM 保護的內容（例如 Netflix）。
- 需要登入才能觀看的影片。
- 轉場、字幕、濾鏡等剪輯功能。
- Windows、Linux、行動裝置，以及桌面 App 打包。
- Phase 2 的音樂與照片功能。

## Further Notes

- 下載行為可能違反來源網站的服務條款；本工具定位為自用，使用者應僅保存有權保存的內容。
- 若日後考慮公開營運，需重新評估：住宅代理流量成本遠高於廣告收入、廣告聯播網的版權與成人內容政策、法律風險。
- 編號為 010：005 由 Vriting 使用，009 由 Alula 使用。
- **審閱時請確認**：上述測試接縫是否符合期望。
