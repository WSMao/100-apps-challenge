import type { ErrorCode } from '../shared/api.ts';

const failures: Record<ErrorCode, { status: number; message: string }> = {
  invalid_url: { status: 400, message: '請貼上以 http 或 https 開頭的影片網址。' },
  unsupported_url: { status: 422, message: '不支援這個網址，請貼上單一影片頁面的網址。' },
  login_required: { status: 422, message: '這支影片需要登入才能觀看，AnyMedia 不支援需登入的影片。' },
  unavailable: { status: 422, message: '無法取得這支影片，可能已刪除、不公開或在你的地區無法觀看。' },
  drm_protected: { status: 422, message: '這支影片受 DRM 保護，無法下載。' },
  tool_missing: { status: 503, message: '找不到 yt-dlp。請在終端機執行 brew install yt-dlp 安裝後再試一次。' },
  ffmpeg_missing: { status: 503, message: '找不到 ffmpeg。請在終端機執行 brew install ffmpeg 安裝後再試一次。' },
  timeout: { status: 504, message: '解析影片逾時，請檢查網路後再試一次。' },
  invalid_quality: { status: 400, message: '畫質選項不正確，請重新選擇。' },
  forbidden: { status: 403, message: '拒絕來自其他來源的請求。' },
  extraction_failed: { status: 422, message: '解析影片失敗。請檢查網路，或更新 yt-dlp 後再試一次。' },
  download_failed: { status: 422, message: '下載失敗。請檢查網路、磁碟空間，或更新 yt-dlp 與 ffmpeg 後再試一次。' },
  output_unwritable: { status: 500, message: '無法寫入輸出資料夾，請檢查資料夾是否存在、權限與磁碟空間。' },
  invalid_segment: { status: 400, message: '片段時間不正確，請重新設定起點與終點。' },
  invalid_title: { status: 400, message: '標題不能是空的，最多 500 個字。' },
  invalid_output: { status: 400, message: '輸出方式不正確，請重新選擇。' },
  invalid_cut_mode: { status: 400, message: '裁切模式不正確，請重新選擇。' },
  clip_failed: { status: 422, message: '裁切影片失敗。請確認 ffmpeg 可執行且磁碟空間足夠（brew install ffmpeg）。' },
  invalid_output_dir: { status: 400, message: '無法使用這個資料夾。請輸入完整路徑（例如 ~/Downloads/AnyMedia），並確認可以寫入。' },
  invalid_language: { status: 400, message: '標題語言不正確，請重新選擇。' },
  invalid_file_name: { status: 400, message: '檔名設定不正確，請重新設定。' },
  invalid_leap: { status: 400, message: '移動的數量請填 1 到 999 的整數。' },
  picker_failed: { status: 500, message: '無法打開選擇資料夾的視窗，請在「設定」中輸入路徑。' },
  file_missing: { status: 404, message: '找不到這個檔案，可能已搬移、改名或刪除。' },
  open_failed: { status: 500, message: '無法開啟這個檔案，請在 Finder 中手動開啟。' },
  storage_failed: { status: 500, message: '無法讀寫下載紀錄或設定檔，請檢查資料夾權限與磁碟空間。' },
};

/** A failure the person using the app is told about. */
export class ServiceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message = failures[code].message) {
    super(message);
    this.code = code;
    this.status = failures[code].status;
  }
}
