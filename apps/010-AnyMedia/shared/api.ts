/** Shapes exchanged between the local service and the interface. */
import type { CutMode, Segment } from './clip.ts';
import type { FileNameStyle } from './fileName.ts';
import type { Leap } from './leap.ts';
import type { DefaultHeight } from './quality.ts';
import type { TitleLanguage } from './titleLanguage.ts';

export interface Quality {
  /** As in "1080p": the shorter side of the frame, so an upright 1080×1920 video is 1080 too. */
  height: number;
}

/** Small pictures of the whole video at even intervals, laid out in rows on a few sheets. */
export interface Film {
  /** The last sheet can hold fewer pictures, and then is smaller. */
  sheets: { url: string; columns: number; rows: number; pictures: number }[];
  secondsPerPicture: number;
  /** Width over height of one picture. */
  ratio: number;
}

/** How the interface can play a video. */
export interface Preview {
  /** Set when YouTube allows its embedded player for this video. */
  youtubeId: string | null;
  /** Where on the local service a `<video>` can play the file itself. */
  relayPath: string | null;
  /** Set when the site offers one. */
  film: Film | null;
}

export interface VideoInfo {
  url: string;
  title: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  /** Frames per second, when the site says it. */
  fps: number | null;
  /** Highest first. Empty when the site does not say how large its formats are. */
  qualities: Quality[];
  preview: Preview;
  /** Above 1 only the first of them is shown and downloaded. */
  videosInPost: number;
}

export interface VideoInfoResponse {
  video: VideoInfo;
}

export type DownloadStatus = 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled';

export type DownloadStage = 'downloading' | 'cutting' | 'converting';

/** Several segments become one file, or one file each. */
export type OutputMode = 'merged' | 'separate';

/** One download job, as the service reports it. */
export interface Download {
  id: string;
  url: string;
  /** Null until the service has looked the video up. */
  title: string | null;
  /** The quality asked for. Null means the highest available. */
  height: number | null;
  /** The parts asked for. Empty means the whole video. */
  segments: Segment[];
  output: OutputMode;
  /** How the parts are cut. Of no effect on a whole video. */
  cutMode: CutMode;
  /** Whether the saved file keeps its sound. */
  sound: boolean;
  status: DownloadStatus;
  /** What a running download is busy with. */
  stage: DownloadStage;
  /** 0–100. */
  progress: number;
  /** Null when nothing is being fetched, or the speed is not known yet. */
  bytesPerSecond: number | null;
  /** Where the finished file was saved, the first one when there are several. Null until then. */
  filePath: string | null;
  /** Every file saved, in the order of the segments. */
  filePaths: string[];
  error: ErrorResponse['error'] | null;
}

/** The body of `POST /api/downloads`: what to download and how. */
export interface NewDownload {
  url: string;
  height: Download['height'];
  segments: Download['segments'];
  output: OutputMode;
  cutMode: CutMode;
  sound: boolean;
  /** A title to use in place of the site's. */
  title?: string;
}

export interface DownloadResponse {
  download: Download;
}

/** `GET /api/downloads`: every job since the service started, oldest first. */
export interface DownloadListResponse {
  downloads: Download[];
}

/** What the person can change, as answered by `GET /api/settings`. */
export interface Settings {
  /** Where finished files are saved. */
  outputDir: string;
  /** The language sites are asked for, which decides titles and file names where a site translates them. */
  titleLanguage: TitleLanguage;
  /** What is put around the title to name saved files. */
  fileName: FileNameStyle;
  /** The number the next download gets, when names are numbered. Only the service changes it. */
  nextNumber: number;
  /** The quality used unless another is picked. Null means the highest available. */
  defaultHeight: DefaultHeight;
  /** How segments are cut. */
  cutMode: CutMode;
  /** How far Shift with an arrow key moves on the timeline. */
  leap: Leap;
}

export interface SettingsResponse {
  settings: Settings;
}

/** One saved file, as remembered across restarts. */
export interface HistoryItem {
  id: string;
  title: string;
  /** Where it was downloaded from. */
  url: string;
  filePath: string;
  /** ISO 8601. */
  savedAt: string;
}

export interface HistoryResponse {
  /** Newest first. */
  history: HistoryItem[];
}

export type ErrorCode =
  | 'invalid_url'
  | 'unsupported_url'
  | 'login_required'
  | 'unavailable'
  | 'drm_protected'
  | 'tool_missing'
  | 'ffmpeg_missing'
  | 'timeout'
  | 'forbidden'
  | 'invalid_quality'
  | 'extraction_failed'
  | 'download_failed'
  | 'output_unwritable'
  | 'invalid_segment'
  | 'invalid_output'
  | 'invalid_title'
  | 'clip_failed'
  | 'invalid_cut_mode'
  | 'invalid_output_dir'
  | 'invalid_language'
  | 'invalid_file_name'
  | 'invalid_leap'
  | 'picker_failed'
  | 'file_missing'
  | 'open_failed'
  | 'storage_failed';

export interface ErrorResponse {
  error: { code: ErrorCode; message: string };
}

/** Whether the external tools can be run, as answered by `GET /api/tools`. */
export interface ToolsStatus {
  ytDlp: { installed: boolean; version: string | null };
  ffmpeg: { installed: boolean };
}
