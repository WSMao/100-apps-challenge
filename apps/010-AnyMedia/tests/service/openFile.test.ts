import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download, postJson } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let saved: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'a b' }), download: { files: { 'a b.mp4': 'x' } } });
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-open-'));
  const openerPath = path.join(workDir, 'opener');
  await writeFile(openerPath, `#!/bin/sh\nprintf '%s\\n' "$@" > '${workDir}/opened'\n`);
  await chmod(openerPath, 0o755);
  service = await startService({ ytDlpPath: ytDlp.path, outputDir: path.join(workDir, 'videos'), openerPath });
  saved = (await download(service)).filePath!;
});
afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

const open = (body: object) => postJson(service, '/api/files/open', body);
const opened = () => readFile(path.join(workDir, 'opened'), 'utf8').catch(() => null);

it('opens a saved file, or shows it in its folder', async () => {
  expect((await open({ filePath: saved })).status).toBe(200);
  expect(await opened()).toBe(`${saved}\n`);

  expect((await open({ filePath: saved, inFolder: true })).status).toBe(200);
  expect(await opened()).toBe(`-R\n${saved}\n`);
});

it('opens nothing that was not saved from here', async () => {
  await rm(path.join(workDir, 'opened'), { force: true });
  const other = path.join(workDir, 'other.mp4');
  await writeFile(other, 'x');

  for (const filePath of [other, '/System/Applications/Calculator.app', '-a', 7, undefined]) {
    expect(await open({ filePath })).toMatchObject({ status: 404, body: { error: { code: 'file_missing' } } });
  }
  expect(await opened()).toBeNull();
});

it('says so when the file is gone', async () => {
  await rm(saved);

  expect(await open({ filePath: saved })).toMatchObject({ status: 404, body: { error: { code: 'file_missing' } } });
});
