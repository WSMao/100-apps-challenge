/**
 * Browser-boundary fakes shared by multi-tab and file tests: Web Locks, BroadcastChannel,
 * and File System Access handles. Other tabs and the user's disk exist only through these.
 */

type Waiter = { mode: 'wait'; grant: () => void; signal?: AbortSignal };

export class FakeLockManager {
  private held = new Set<string>();
  private queues = new Map<string, Waiter[]>();

  async request(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: { name: string } | null) => Promise<void> | void
  ): Promise<void> {
    if (this.held.has(name)) {
      if (options.ifAvailable) {
        await callback(null);
        return;
      }
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { mode: 'wait', grant: resolve, signal: options.signal };
        options.signal?.addEventListener('abort', () => {
          const q = this.queues.get(name) ?? [];
          this.queues.set(name, q.filter((w) => w !== waiter));
          reject(new DOMException('aborted', 'AbortError'));
        });
        this.queues.set(name, [...(this.queues.get(name) ?? []), waiter]);
      });
    }
    this.held.add(name);
    try {
      await callback({ name });
    } finally {
      this.held.delete(name);
      const [next, ...rest] = this.queues.get(name) ?? [];
      this.queues.set(name, rest);
      next?.grant();
    }
  }

  async query() {
    return { held: [...this.held].map((name) => ({ name })), pending: [] };
  }

  /** Simulates another tab holding `name` until the returned release function is called. */
  holdFromOtherTab(name: string): () => void {
    let release!: () => void;
    void this.request(name, {}, () => new Promise<void>((r) => (release = r)));
    return () => release();
  }

  isHeld(name: string): boolean {
    return this.held.has(name);
  }
}

export class FakeChannelHub {
  sent: unknown[] = [];
  private listeners: Array<(data: unknown) => void> = [];
  channel() {
    return {
      postMessage: (data: unknown) => {
        this.sent.push(data);
      },
      onMessage: (fn: (data: unknown) => void) => {
        this.listeners.push(fn);
      },
    };
  }
  deliverFromOtherTab(data: unknown) {
    this.listeners.forEach((fn) => fn(data));
  }
}


/** A file on the user's disk behind a File System Access handle. */
export class FakeFileHandle {
  readonly kind = 'file';
  content: string;
  lastModified: number;
  writes = 0;
  permission: 'granted' | 'prompt' | 'denied' = 'granted';
  /** What `requestPermission` grants (it needs a user gesture in a real browser). */
  grantOnRequest: 'granted' | 'denied' = 'granted';
  failWrites = false;

  constructor(
    readonly name: string,
    content = '',
    lastModified = 0
  ) {
    this.content = content;
    this.lastModified = lastModified;
  }

  async getFile(): Promise<File> {
    return new File([this.content], this.name, { lastModified: this.lastModified });
  }

  async createWritable() {
    if (this.failWrites) throw new Error('NoModificationAllowedError');
    let buffer = '';
    return {
      write: async (data: string | Blob) => {
        buffer += typeof data === 'string' ? data : await data.text();
      },
      close: async () => {
        this.content = buffer;
        this.lastModified = Date.now();
        this.writes += 1;
      },
    };
  }

  async queryPermission() {
    return this.permission;
  }

  async requestPermission() {
    this.permission = this.grantOnRequest;
    return this.permission;
  }
}
