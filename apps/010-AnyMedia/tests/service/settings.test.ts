import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download, getJson, postJson } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let outputDir: string;
let dataDir: string;

const start = () => startService({ ytDlpPath: ytDlp.path, outputDir, dataDir });

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'x' }), download: { files: { 'a.mp4': 'x' } } });
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-settings-'));
  outputDir = path.join(workDir, 'videos');
  dataDir = path.join(workDir, 'data');
  service = await start();
});
afterEach(async () => {
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const choose = (folder: unknown) => postJson(service, '/api/settings', { outputDir: folder });
const settings = async () => (await getJson(service, '/api/settings')).body;

describe('choosing the output folder', () => {
  it('starts with the configured folder', async () => {
    expect(await settings()).toEqual({ settings: { outputDir } });
  });

  it('saves later downloads into the chosen folder', async () => {
    const chosen = path.join(workDir, 'My Videos');

    const response = await choose(chosen);

    expect(response).toEqual({ status: 200, body: { settings: { outputDir: chosen } } });
    expect((await download(service)).filePath).toBe(path.join(chosen, 'a.mp4'));
  });
});

describe('after the app is restarted', () => {
  it('remembers the chosen folder', async () => {
    const chosen = path.join(workDir, 'kept');
    await choose(chosen);

    await service.close();
    service = await start();

    expect(await settings()).toEqual({ settings: { outputDir: chosen } });
    expect((await download(service)).filePath).toBe(path.join(chosen, 'a.mp4'));
  });
});

describe('a folder that cannot be used', () => {
  const refused = async (folder: unknown) => {
    const response = await choose(folder);
    expect(response).toMatchObject({ status: 400, body: { error: { code: 'invalid_output_dir' } } });
    expect(await settings()).toEqual({ settings: { outputDir } });
  };

  it.each([undefined, null, 7, '', '   ', 'videos', './videos', '../videos', '~someone/videos', '/tmp/a\0b'])(
    'refuses %j',
    refused,
  );

  it('refuses a file, or a folder inside one', async () => {
    const file = path.join(workDir, 'notes.txt');
    await writeFile(file, 'x');

    await refused(file);
    await refused(path.join(file, 'videos'));
  });

  it('refuses a folder files cannot be written to', async () => {
    // /proc refuses new files even to root, which ignores permission bits.
    await refused(process.platform === 'linux' ? '/proc' : '/dev');
  });
});

describe('accepting a folder', () => {
  it('leaves nothing behind in it', async () => {
    const chosen = path.join(workDir, 'new');

    await choose(chosen);

    expect(await readdir(chosen)).toEqual([]);
  });

  it('reads ~ as the home folder and tidies the path', async () => {
    await mkdir(path.join(workDir, 'a'));

    expect((await choose(`${workDir}/a/../b/`)).body).toEqual({ settings: { outputDir: path.join(workDir, 'b') } });
    vi.stubEnv('HOME', workDir);
    expect((await choose('~/c')).body).toEqual({ settings: { outputDir: path.join(workDir, 'c') } });
    vi.unstubAllEnvs();
  });
});
