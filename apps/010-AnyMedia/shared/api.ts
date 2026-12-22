/** Shapes exchanged between the local service and the interface. */

export interface Quality {
  /** Frame height in pixels, e.g. 1080. */
  height: number;
}

export interface VideoInfo {
  url: string;
  title: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  /** Highest first. Empty when the site does not say how tall its formats are. */
  qualities: Quality[];
}

export interface VideoInfoResponse {
  video: VideoInfo;
}

export type DownloadStatus = 'downloading' | 'completed' | 'failed';

/** One download job, as the service reports it. */
export interface Download {
  id: string;
  url: string;
  /** Null until the service has looked the video up. */
  title: string | null;
  /** The quality asked for. Null means the highest available. */
  height: number | null;
  status: DownloadStatus;
  /** 0–100. */
  progress: number;
  /** Where the finished file was saved. Null until then. */
  filePath: string | null;
  error: ErrorResponse['error'] | null;
}

export interface DownloadResponse {
  download: Download;
}

export type ErrorCode =
  | 'invalid_url'
  | 'unsupported_url'
  | 'login_required'
  | 'unavailable'
  | 'drm_protected'
  | 'tool_missing'
  | 'timeout'
  | 'forbidden'
  | 'invalid_quality'
  | 'extraction_failed'
  | 'download_failed'
  | 'output_unwritable';

export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}

/** Whether the external tools can be run, as answered by `GET /api/tools`. */
export interface ToolsStatus {
  ytDlp: { installed: boolean; version: string | null };
  ffmpeg: { installed: boolean };
}
