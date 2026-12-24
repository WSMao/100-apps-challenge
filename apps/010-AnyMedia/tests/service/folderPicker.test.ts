import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import { getJson, postJson } from '../support/serviceClient.ts';

let service: RunningService;
let workDir: string;
let outputDir: string;
let picker: string;

/** Stands in for `osascript`: notes what it was given, then does as told. */
async function pickerDoes(script: string) {
  await writeFile(picker, `#!/bin/sh\necho run >> '${workDir}/runs'\nprintf '%s' "$3" > '${workDir}/shown'\n${script}\n`);
  await chmod(picker, 0o755);
}

beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-pick-'));
  outputDir = path.join(workDir, 'videos');
  picker = path.join(workDir, 'picker');
  service = await startService({ outputDir, pickerPath: picker });
});
afterEach(async () => {
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const pick = () => postJson(service, '/api/settings/pick-folder', {});
const current = async () => (await getJson(service, '/api/settings')).body as { settings: { outputDir: string } };

it('saves the folder that is picked, starting from the one in use', async () => {
  const chosen = path.join(workDir, '我的 "影片"');
  await mkdir(chosen);
  await pickerDoes(`printf '%s/\\n' '${chosen}'`);

  expect(await pick()).toMatchObject({ status: 200, body: { settings: { outputDir: chosen } } });
  expect((await current()).settings.outputDir).toBe(chosen);
  expect(await readFile(path.join(workDir, 'shown'), 'utf8')).toBe(outputDir);
});

it('changes nothing when the window is closed', async () => {
  await pickerDoes('echo');

  expect(await pick()).toMatchObject({ status: 200, body: { settings: { outputDir } } });
});

it('says so when there is no window to be had', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await pickerDoes('exit 1');

  expect(await pick()).toMatchObject({ status: 500, body: { error: { code: 'picker_failed' } } });
  expect((await current()).settings.outputDir).toBe(outputDir);
});

it('opens one window however often it is asked', async () => {
  await pickerDoes('sleep 1; echo');

  await Promise.all([pick(), pick()]);

  expect(await readFile(path.join(workDir, 'runs'), 'utf8')).toBe('run\n');
});
