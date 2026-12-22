import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ToolsStatus } from '../shared/api.ts';

const run = promisify(execFile);

/** What the tool prints about its version, or `null` when it cannot be run. */
async function versionOutput(executable: string, args: string[]): Promise<string | null> {
  try {
    return (await run(executable, args, { timeout: 30_000, killSignal: 'SIGKILL' })).stdout;
  } catch {
    return null;
  }
}

export const canRunFfmpeg = async (ffmpegPath: string) => (await versionOutput(ffmpegPath, ['-version'])) !== null;

export async function checkTools(ytDlpPath: string, ffmpegPath: string): Promise<ToolsStatus> {
  const [ytDlp, ffmpeg] = await Promise.all([
    versionOutput(ytDlpPath, ['--ignore-config', '--version']),
    canRunFfmpeg(ffmpegPath),
  ]);
  return {
    ytDlp: { installed: ytDlp !== null, version: ytDlp?.trim() || null },
    ffmpeg: { installed: ffmpeg },
  };
}
