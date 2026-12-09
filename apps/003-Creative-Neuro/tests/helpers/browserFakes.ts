/**
 * Browser-boundary fakes shared by multi-tab and file tests: Web Locks, BroadcastChannel,
 * and File System Access handles. Other tabs and the user's disk exist only through these.
 */

/**
 * Web Locks in shared mode, the way projects use them: every tab that has a project open holds a
 * shared lock on it, so `query()` lists one entry per tab. Shared locks never block each other.
 */
export class FakeLockManager {
  private held: Array<{ name: string; mode: 'shared' }> = [];

  async request(
    name: string,
    _options: { mode?: 'shared' | 'exclusive'; ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: { name: string } | null) => Promise<void> | void
  ): Promise<void> {
    const entry = { name, mode: 'shared' as const };
    this.held.push(entry);
    try {
      await callback({ name });
    } finally {
      this.held = this.held.filter((e) => e !== entry);
    }
  }

  async query() {
    return { held: this.held.map((e) => ({ ...e })), pending: [] };
  }

  /** Simulates another tab having `name` open until the returned release function is called. */
  holdFromOtherTab(name: string): () => void {
    let release!: () => void;
    void this.request(name, { mode: 'shared' }, () => new Promise<void>((r) => (release = r)));
    return () => release();
  }

  /** How many tabs (including this one) hold `name`. */
  holders(name: string): number {
    return this.held.filter((e) => e.name === name).length;
  }

  isHeld(name: string): boolean {
    return this.holders(name) > 0;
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


