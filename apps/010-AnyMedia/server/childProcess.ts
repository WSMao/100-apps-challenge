import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';

// Every tool a job runs goes through here, so that cancelling also reaches what the tool started.

/** Process groups still running. */
const groups = new Set<number>();

/** Kills the process and everything it started. */
function killGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Nothing of the group is left.
  }
}

export interface RunOptions {
  signal?: AbortSignal;
  /** Takes stdout. Without it, stdout is thrown away. */
  readStdout?: (stdout: Readable) => void;
}

/**
 * Runs a command in its own process group and waits for it to end. `stderr` holds the end of what it
 * printed. Rejects when the command cannot be started, or with the signal's reason when aborted.
 */
export async function runProcess(command: string, args: string[], { signal, readStdout }: RunOptions = {}) {
  signal?.throwIfAborted();
  const child = spawn(command, args, { detached: true, stdio: ['ignore', readStdout ? 'pipe' : 'ignore', 'pipe'] });
  const { pid } = child;
  const kill = () => pid && killGroup(pid);
  if (pid) groups.add(pid);
  signal?.addEventListener('abort', kill);
  if (child.stdout) readStdout!(child.stdout);
  let stderr = '';
  // Only the end matters: that is where the reason is.
  child.stderr!.setEncoding('utf8').on('data', (chunk) => (stderr = (stderr + chunk).slice(-64 * 1024)));
  // A helper can outlive the command and hold its pipes open; end it with the command.
  child.on('exit', kill);
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    signal?.throwIfAborted();
    return { code, stderr };
  } finally {
    signal?.removeEventListener('abort', kill);
    if (pid) groups.delete(pid);
  }
}
