import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { plainFileName } from '../../shared/fileName.ts';
import { defaultLeap } from '../../shared/leap.ts';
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
    expect(await settings()).toEqual({ settings: { outputDir, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });

  it('saves later downloads into the chosen folder', async () => {
    const chosen = path.join(workDir, 'My Videos');

    const response = await choose(chosen);

    expect(response).toEqual({ status: 200, body: { settings: { outputDir: chosen, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } } });
    expect((await download(service)).filePath).toBe(path.join(chosen, 'a.mp4'));
  });
});

describe('choosing the language of titles', () => {
  const chooseLanguage = (titleLanguage: unknown) => postJson(service, '/api/settings', { titleLanguage });
  /** The languages yt-dlp was told to ask for on its latest run, looking up or downloading. */
  const askedFor = async (lookingUp: boolean) => {
    const args = (await ytDlp.calls()).filter((call) => call.includes('--dump-single-json') === lookingUp).at(-1)!;
    return args[args.indexOf('--add-headers') + 1];
  };

  it('asks sites for Traditional Chinese unless told otherwise', async () => {
    await postJson(service, '/api/video-info', { url: 'https://videos.test/watch' });

    expect(await askedFor(true)).toBe('Accept-Language:zh-TW,zh;q=0.9,en;q=0.5');
  });

  it('asks for the chosen one, also when a download has to look the video up', async () => {
    expect(await chooseLanguage('ja')).toEqual({ status: 200, body: { settings: { outputDir, titleLanguage: 'ja', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } } });

    await download(service);

    expect(await askedFor(true)).toBe('Accept-Language:ja,en;q=0.5');
    expect(await askedFor(false)).toBe('Accept-Language:ja,en;q=0.5');
  });

  it('is kept when the folder changes, and the other way round', async () => {
    const chosen = path.join(workDir, 'both');
    await chooseLanguage('ko');
    await choose(chosen);
    await chooseLanguage('en');

    expect(await settings()).toEqual({ settings: { outputDir: chosen, titleLanguage: 'en', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });

  it('keeps the folder saved before there was a language to choose', async () => {
    const chosen = path.join(workDir, 'old');
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({ outputDir: chosen }));

    expect(await settings()).toEqual({ settings: { outputDir: chosen, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });

  it.each([null, 7, '', 'xx', 'en\r\nCookie: x'])('refuses %j', async (language) => {
    expect(await chooseLanguage(language)).toMatchObject({ status: 400, body: { error: { code: 'invalid_language' } } });
    expect(await settings()).toEqual({ settings: { outputDir, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });
});

describe('naming saved files', () => {
  const chooseName = (fileName: unknown) => postJson(service, '/api/settings', { fileName });
  const today = () => new Date().toLocaleDateString('sv-SE');

  it('puts the prefix, the suffix and the day around the title', async () => {
    const fileName = { prefix: '旅行-', title: '', suffix: '_備份', date: true, number: false };
    const before = today();

    expect(await chooseName(fileName)).toEqual({ status: 200, body: { settings: { outputDir, titleLanguage: 'zh-TW', fileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } } });

    const { filePath } = await download(service);
    expect([before, today()].map((day) => path.join(outputDir, `${day} 旅行-a_備份.mp4`))).toContain(filePath);
  });

  it('is remembered after a restart, and kept when something else changes', async () => {
    const fileName = { prefix: 'x ', title: '', suffix: '', date: false, number: false };
    await chooseName(fileName);
    await postJson(service, '/api/settings', { titleLanguage: 'ja' });

    await service.close();
    service = await start();

    expect(await settings()).toEqual({ settings: { outputDir, titleLanguage: 'ja', fileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });

  it.each([
    null,
    'x',
    {},
    { prefix: '../', title: '', suffix: '', date: false, number: false },
    { prefix: '', title: '', suffix: 'a:b', date: false, number: false },
    { prefix: '', title: '', suffix: 'a\0', date: false, number: false },
    { prefix: 'x'.repeat(21), title: '', suffix: '', date: false, number: false },
    { prefix: '', title: 'a/b', suffix: '', date: false, number: false },
    { prefix: '', title: 'x'.repeat(101), suffix: '', date: false, number: false },
    { prefix: '', title: '', suffix: '', date: 'yes', number: false },
  ])('refuses %j', async (fileName) => {
    expect(await chooseName(fileName)).toMatchObject({ status: 400, body: { error: { code: 'invalid_file_name' } } });
    expect(await settings()).toEqual({ settings: { outputDir, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });
});

describe('choosing the default quality', () => {
  it.each([null, 720])('keeps %j after a restart', async (defaultHeight) => {
    expect(await postJson(service, '/api/settings', { defaultHeight })).toMatchObject({ status: 200, body: { settings: { defaultHeight } } });

    await service.close();
    service = await start();

    expect(await settings()).toMatchObject({ settings: { outputDir, defaultHeight } });
  });

  it.each([0, 1081, '1080', {}])('refuses %j', async (defaultHeight) => {
    const response = await postJson(service, '/api/settings', { defaultHeight });

    expect(response).toMatchObject({ status: 400, body: { error: { code: 'invalid_quality' } } });
    expect(await settings()).toMatchObject({ settings: { defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
  });
});

describe('after the app is restarted', () => {
  it('remembers the chosen folder', async () => {
    const chosen = path.join(workDir, 'kept');
    await choose(chosen);

    await service.close();
    service = await start();

    expect(await settings()).toEqual({ settings: { outputDir: chosen, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
    expect((await download(service)).filePath).toBe(path.join(chosen, 'a.mp4'));
  });
});

describe('a folder that cannot be used', () => {
  const refused = async (folder: unknown) => {
    const response = await choose(folder);
    expect(response).toMatchObject({ status: 400, body: { error: { code: 'invalid_output_dir' } } });
    expect(await settings()).toEqual({ settings: { outputDir, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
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

    expect((await choose(`${workDir}/a/../b/`)).body).toEqual({ settings: { outputDir: path.join(workDir, 'b'), titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
    vi.stubEnv('HOME', workDir);
    expect((await choose('~/c')).body).toEqual({ settings: { outputDir: path.join(workDir, 'c'), titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
    vi.unstubAllEnvs();
  });
});

describe('how the timeline moves and cuts', () => {
  const save = (changes: object) => postJson(service, '/api/settings', changes);

  it('remembers the distance for Shift with an arrow, and how to cut', async () => {
    const chosen = { cutMode: 'fast', leap: { size: 3, unit: 'seconds' } };
    expect(await save(chosen)).toMatchObject({ status: 200, body: { settings: chosen } });

    await service.close();
    service = await start();
    expect(await settings()).toMatchObject({ settings: chosen });
  });

  it.each([{ size: 0, unit: 'frames' }, { size: 1.5, unit: 'frames' }, { size: 1000, unit: 'seconds' }, { size: 3, unit: 'hours' }, null])(
    'refuses to move by %j',
    async (leap) => {
      expect(await save({ leap })).toMatchObject({ status: 400, body: { error: { code: 'invalid_leap' } } });
      expect(await settings()).toMatchObject({ settings: { leap: defaultLeap } });
    },
  );

  it('refuses a way to cut it does not know', async () => {
    expect(await save({ cutMode: 'x' })).toMatchObject({ status: 400, body: { error: { code: 'invalid_cut_mode' } } });
  });
});

describe('numbering the files', () => {
  const style = { prefix: '', title: '', suffix: '', date: false, number: true };
  const save = (changes: object) => postJson(service, '/api/settings', changes);
  const name = async () => path.basename((await download(service)).filePath!);

  it('counts every download that is saved, also over a restart, and begins again when turned on again', async () => {
    await save({ fileName: style });
    expect([await name(), await name()]).toEqual(['a 1.mp4', 'a 2.mp4']);

    await ytDlp.respond({ stdout: JSON.stringify({ title: 'x' }), download: { stderr: 'ERROR: no', exitCode: 1 } });
    expect((await download(service)).status).toBe('failed');
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'x' }), download: { files: { 'a.mp4': 'x' } } });
    await service.close();
    service = await start();
    // Changing something else does not disturb the count.
    await save({ fileName: { ...style, suffix: '_b' } });
    expect(await name()).toBe('a_b 3.mp4');

    await save({ fileName: { ...style, number: false } });
    expect(await name()).toBe('a.mp4');
    await save({ fileName: { ...style, suffix: '_c' } });
    expect(await name()).toBe('a_c 1.mp4');
  });

  it('keeps the names set before there were numbers', async () => {
    await service.close();
    await mkdir(dataDir, { recursive: true });
    const fileName = { prefix: '旅行-', suffix: '', date: true };
    await writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({ outputDir, fileName }));
    service = await start();

    expect(await settings()).toMatchObject({ settings: { fileName: { ...fileName, title: '', number: false } } });
  });
});

describe('a title typed by hand', () => {
  it('names the job, the file and the history, inside the output folder', async () => {
    const done = await download(service, { title: ' ../我的/影片 ' });

    expect(done).toMatchObject({ status: 'completed', title: '../我的/影片', filePath: path.join(outputDir, '_.⧸我的⧸影片.mp4') });
    expect((await getJson(service, '/api/history')).body).toMatchObject({ history: [{ title: '../我的/影片' }] });
  });

  it('goes before the title set for all files, which only changes the name of the file', async () => {
    const fileName = { prefix: '', title: '家庭影片', suffix: '', date: false, number: true };
    await postJson(service, '/api/settings', { fileName });

    expect(await download(service)).toMatchObject({ title: 'x', filePath: path.join(outputDir, '家庭影片 1.mp4') });
    expect((await download(service, { title: '生日' })).filePath).toBe(path.join(outputDir, '生日 2.mp4'));
  });

  it.each(['', '  ', 5, 'x'.repeat(501)])('refuses %j', async (title) => {
    expect(await postJson(service, '/api/downloads', { url: 'https://videos.test/a', title })).toMatchObject({
      status: 400,
      body: { error: { code: 'invalid_title' } },
    });
  });
});
