import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** What the stand-in `yt-dlp` executable does the next time it is run. */
export interface Scenario {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  delayMs?: number;
  /** When set, a run without `--dump-single-json` plays this download instead. */
  download?: DownloadScenario;
}

export interface DownloadScenario {
  /** The format ids announced before downloading, e.g. ['137', '140']. */
  formatIds?: string[];
  /** The picture's codec, announced with them. */
  vcodec?: string;
  /** Progress reports: [format id, downloaded bytes, total bytes, bytes per second]. */
  progress?: [string, number, number, number?][];
  /** Files left in the folder given by `--paths`, by name. */
  files?: Record<string, string>;
  /** Real files copied into that folder: name → source path. */
  copies?: Record<string, string>;
  /** Symbolic links left in that folder: name → target. */
  links?: Record<string, string>;
  /** Stop after the progress reports until `release()` is called. */
  hold?: boolean;
  stderr?: string;
  exitCode?: number;
  /** Start a child process, as yt-dlp does with ffmpeg, that keeps appending to this file. */
  helperWrites?: string;
}

export interface FakeYtDlp {
  path: string;
  respond(scenario: Scenario): Promise<void>;
  /** The argument vector of every run so far. */
  calls(): Promise<string[][]>;
  /** The video details the latest download was given. */
  details(): Promise<unknown>;
  /** Lets a held download finish. */
  release(): Promise<void>;
  remove(): Promise<void>;
}

const script = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const dir = __dirname;
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify(process.argv.slice(2)) + '\\n');
const scenario = JSON.parse(fs.readFileSync(path.join(dir, 'scenario.json'), 'utf8'));
function playDownload({ formatIds = ['18'], vcodec = 'NA', progress = [], files = {}, links = {}, copies = {}, hold, stderr = '', exitCode = 0, helperWrites }) {
  if (helperWrites) {
    // Gives up after a few seconds so a test that fails leaves no process behind.
    const beat = "const fs = require('node:fs'); setInterval(() => fs.appendFileSync(process.argv[1], '.'), 10); setTimeout(() => process.exit(), 8000)";
    require('node:child_process').spawn(process.execPath, ['-e', beat, helperWrites], { stdio: 'ignore' });
  }
  const args = process.argv.slice(2);
  const folder = args[args.indexOf('--paths') + 1];
  // Kept for the test to read: the service removes its own copy.
  fs.copyFileSync(args[args.indexOf('--load-info-json') + 1], path.join(dir, 'details.json'));
  process.stdout.write('anymedia-formats ' + formatIds.join('+') + ' ' + vcodec + '\\n');
  for (const [id, done, total, speed = 'NA'] of progress) process.stdout.write(['anymedia-progress', id, done, total, 'NA', speed].join(' ') + '\\n');
  const finish = () => {
    // A test that removed the fake is over, so a run still held then gives up.
    if (!fs.existsSync(dir)) process.exit(1);
    if (hold && !fs.existsSync(path.join(dir, 'release'))) return setTimeout(finish, 10);
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), content);
    for (const [name, source] of Object.entries(copies)) fs.copyFileSync(source, path.join(folder, name));
    for (const [name, target] of Object.entries(links)) fs.symlinkSync(target, path.join(folder, name));
    process.stderr.write(stderr);
    process.exitCode = exitCode;
  };
  finish();
}
setTimeout(() => {
  if (scenario.download && !process.argv.includes('--dump-single-json')) return playDownload(scenario.download);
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
  const respond = async (scenario: Scenario) => {
    await rm(path.join(dir, 'release'), { force: true });
    await writeFile(path.join(dir, 'scenario.json'), JSON.stringify(scenario));
  };
  await respond({});
  return {
    path: executable,
    respond,
    release: () => writeFile(path.join(dir, 'release'), ''),
    async calls() {
      const log = await readFile(path.join(dir, 'calls.jsonl'), 'utf8').catch(() => '');
      return log.split('\n').filter(Boolean).map((line) => JSON.parse(line) as string[]);
    },
    details: async () => JSON.parse(await readFile(path.join(dir, 'details.json'), 'utf8')) as unknown,
    // A run that nobody waits for any more may still be writing.
    remove: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}
