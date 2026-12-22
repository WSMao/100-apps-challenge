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

export type ErrorCode =
  | 'invalid_url'
  | 'unsupported_url'
  | 'login_required'
  | 'unavailable'
  | 'drm_protected'
  | 'tool_missing'
  | 'timeout'
  | 'forbidden'
  | 'extraction_failed';

export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}

/** Whether the external tools can be run, as answered by `GET /api/tools`. */
export interface ToolsStatus {
  ytDlp: { installed: boolean; version: string | null };
  ffmpeg: { installed: boolean };
}
