import { spawn } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startService, type ServiceOptions } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());

const checkTools = async (options: ServiceOptions) => {
  const service = await startService(options);
  try {
    return await (await fetch(`${service.url}/api/tools`)).json();
  } finally {
    await service.close();
  }
};

describe('checking the external tools', () => {
  it('reports the version of yt-dlp', async () => {
    await ytDlp.respond({ stdout: '2026.09.01\n' });

    expect(await checkTools({ ytDlpPath: ytDlp.path })).toMatchObject({
      ytDlp: { installed: true, version: '2026.09.01' },
    });
  });

  it('says yt-dlp is not installed when it cannot be run', async () => {
    expect(await checkTools({ ytDlpPath: '/nonexistent/yt-dlp' })).toMatchObject({
      ytDlp: { installed: false, version: null },
    });
  });

  it('says whether ffmpeg is installed', async () => {
    await ytDlp.respond({ stdout: 'ffmpeg version 7.1\n' });

    expect(await checkTools({ ytDlpPath: ytDlp.path, ffmpegPath: ytDlp.path })).toMatchObject({
      ffmpeg: { installed: true },
    });
    expect(await ytDlp.calls()).toContainEqual(['-version']);
    expect(await checkTools({ ytDlpPath: ytDlp.path, ffmpegPath: '/nonexistent/ffmpeg' })).toMatchObject({
      ffmpeg: { installed: false },
    });
  });
});

describe('the started service (pnpm start)', () => {
  it('checks the ffmpeg named by ANYMEDIA_FFMPEG_PATH', async () => {
    await ytDlp.respond({ stdout: '2026.09.01\n' });
    const child = spawn(process.execPath, [path.resolve(import.meta.dirname, '../../server/main.ts')], {
      env: {
        ...process.env,
        ANYMEDIA_PORT: '0',
        ANYMEDIA_YTDLP_PATH: ytDlp.path,
        ANYMEDIA_FFMPEG_PATH: ytDlp.path,
      },
    });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        child.stdout.on('data', (chunk) => {
          const found = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
          if (found) resolve(found[0]);
        });
        child.on('exit', () => reject(new Error('service exited early')));
      });
      const before = (await ytDlp.calls()).length;

      await fetch(`${url}/api/tools`);

      expect((await ytDlp.calls()).slice(before)).toContainEqual(['-version']);
    } finally {
      child.kill();
    }
  });
});
