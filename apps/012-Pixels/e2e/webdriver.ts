/**
 * The few W3C WebDriver calls the end-to-end test needs, spoken to `tauri-driver`.
 */
const SERVER = 'http://127.0.0.1:4444';
/** The key under which the protocol returns an element reference. */
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(SERVER + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { value } = (await response.json()) as { value: T };
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value)}`);
  return value;
}

export class Session {
  private readonly path: string;

  private constructor(path: string) {
    this.path = path;
  }

  static async start(application: string): Promise<Session> {
    const { sessionId } = await call<{ sessionId: string }>('POST', '/session', {
      capabilities: { alwaysMatch: { 'tauri:options': { application } } },
    });
    return new Session(`/session/${sessionId}`);
  }

  end = () => call('DELETE', this.path);

  /** Runs `script` in the current window; a returned promise is awaited. */
  run<T>(script: string, ...args: unknown[]): Promise<T> {
    return call('POST', `${this.path}/execute/sync`, { script, args });
  }

  /** Makes the window showing `page` the current one. */
  async switchTo(page: string): Promise<void> {
    for (const handle of await call<string[]>('GET', `${this.path}/window/handles`)) {
      await call('POST', `${this.path}/window`, { handle });
      if ((await call<string>('GET', `${this.path}/url`)).endsWith(`/${page}`)) return;
    }
    throw new Error(`no window shows ${page}`);
  }

  async click(xpath: string): Promise<void> {
    const element = await call<Record<string, string>>('POST', `${this.path}/element`, {
      using: 'xpath',
      value: xpath,
    });
    await call('POST', `${this.path}/element/${element[ELEMENT]}/click`, {});
  }

  /** Presses the left button at `from` and releases it at `to`, in viewport pixels. */
  async drag(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
    const move = (point: { x: number; y: number }) => ({
      type: 'pointerMove',
      duration: 100,
      origin: 'viewport',
      ...point,
    });
    await call('POST', `${this.path}/actions`, {
      actions: [
        {
          type: 'pointer',
          id: 'mouse',
          parameters: { pointerType: 'mouse' },
          actions: [
            move(from),
            { type: 'pointerDown', button: 0 },
            move(to),
            { type: 'pointerUp', button: 0 },
          ],
        },
      ],
    });
  }
}

/** Polls `read` until it returns something truthy, and returns that. */
export async function until<T>(
  what: string,
  read: () => Promise<T | false | null | undefined>,
  timeout = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeout;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${String(last)}` : ''}`);
}
