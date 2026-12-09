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


