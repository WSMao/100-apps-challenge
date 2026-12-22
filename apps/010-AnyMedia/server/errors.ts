import type { ErrorCode } from '../shared/api.ts';

const failures: Record<ErrorCode, { status: number; message: string }> = {
  invalid_url: { status: 400, message: '請貼上以 http 或 https 開頭的影片網址。' },
  unsupported_url: { status: 422, message: '不支援這個網址，請貼上單一影片頁面的網址。' },
  login_required: { status: 422, message: '這支影片需要登入才能觀看，AnyMedia 不支援需登入的影片。' },
  unavailable: { status: 422, message: '無法取得這支影片，可能已刪除、不公開或在你的地區無法觀看。' },
  drm_protected: { status: 422, message: '這支影片受 DRM 保護，無法下載。' },
  tool_missing: { status: 503, message: '找不到 yt-dlp。請在終端機執行 brew install yt-dlp 安裝後再試一次。' },
  timeout: { status: 504, message: '解析影片逾時，請檢查網路後再試一次。' },
  forbidden: { status: 403, message: '拒絕來自其他來源的請求。' },
  extraction_failed: { status: 422, message: '解析影片失敗。請檢查網路，或更新 yt-dlp 後再試一次。' },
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
