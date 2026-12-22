import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** What the stand-in `yt-dlp` executable does the next time it is run. */
export interface Scenario {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  delayMs?: number;
}

export interface FakeYtDlp {
  path: string;
  respond(scenario: Scenario): Promise<void>;
  /** The argument vector of every run so far. */
  calls(): Promise<string[][]>;
  remove(): Promise<void>;
}

const script = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const dir = __dirname;
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify(process.argv.slice(2)) + '\\n');
const scenario = JSON.parse(fs.readFileSync(path.join(dir, 'scenario.json'), 'utf8'));
setTimeout(() => {
  process.stderr.write(scenario.stderr ?? '');
  process.stdout.write(scenario.stdout ?? '');
  process.exitCode = scenario.exitCode ?? 0;
}, scenario.delayMs ?? 0);
`;

export async function createFakeYtDlp(): Promise<FakeYtDlp> {
  const dir = await mkdtemp(path.join(tmpdir(), 'anymedia-ytdlp-'));
  const executable = path.join(dir, 'yt-dlp');
  await writeFile(executable, script);
  await chmod(executable, 0o755);
  const respond = (scenario: Scenario) => writeFile(path.join(dir, 'scenario.json'), JSON.stringify(scenario));
  await respond({});
  return {
    path: executable,
    respond,
    async calls() {
      const log = await readFile(path.join(dir, 'calls.jsonl'), 'utf8').catch(() => '');
      return log.split('\n').filter(Boolean).map((line) => JSON.parse(line) as string[]);
    },
    remove: () => rm(dir, { recursive: true, force: true }),
  };
}
