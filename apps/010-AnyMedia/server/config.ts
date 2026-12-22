import { existsSync } from 'node:fs';
import path from 'node:path';

const appDir = path.resolve(import.meta.dirname, '..');

/** Settings from the environment, with the app's optional `.env` filling the gaps. */
export function loadConfig() {
  const envFile = path.join(appDir, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return {
    port: Number(process.env.ANYMEDIA_PORT || 4910),
    ytDlpPath: process.env.ANYMEDIA_YTDLP_PATH || 'yt-dlp',
    ffmpegPath: process.env.ANYMEDIA_FFMPEG_PATH || 'ffmpeg',
    staticDir: process.env.ANYMEDIA_STATIC_DIR || path.join(appDir, 'dist'),
  };
}
