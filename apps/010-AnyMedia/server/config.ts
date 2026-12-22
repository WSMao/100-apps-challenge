import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const appDir = path.resolve(import.meta.dirname, '..');

export const defaultOutputDir = path.join(homedir(), 'Downloads', 'AnyMedia');

export const defaultDataDir = path.join(homedir(), 'Library', 'Application Support', 'AnyMedia');

export const expandHome = (folder: string) => folder.replace(/^~(?=$|\/)/, homedir());

/** Settings from the environment, with the app's optional `.env` filling the gaps. */
export function loadConfig() {
  const envFile = path.join(appDir, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return {
    port: Number(process.env.ANYMEDIA_PORT || 4910),
    ytDlpPath: process.env.ANYMEDIA_YTDLP_PATH || 'yt-dlp',
    ffmpegPath: process.env.ANYMEDIA_FFMPEG_PATH || 'ffmpeg',
    outputDir: expandHome(process.env.ANYMEDIA_OUTPUT_DIR || defaultOutputDir),
    dataDir: expandHome(process.env.ANYMEDIA_DATA_DIR || defaultDataDir),
    staticDir: process.env.ANYMEDIA_STATIC_DIR || path.join(appDir, 'dist'),
  };
}
