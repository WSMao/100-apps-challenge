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
  /** The file was moved or deleted on disk. */
  removed = false;

  constructor(
    readonly name: string,
    content = '',
    lastModified = 0
  ) {
    this.content = content;
    this.lastModified = lastModified;
  }

  async getFile(): Promise<File> {
    if (this.removed) throw Object.assign(new Error('A requested file could not be found.'), { name: 'NotFoundError' });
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

  /** Same file on disk: handles survive IndexedDB by reference in the in-memory fallback. */
  async isSameEntry(other: unknown) {
    return other === this;
  }
}

/** A folder on the user's disk behind a File System Access directory handle. */
export class FakeDirectoryHandle {
  readonly kind = 'directory';
  readonly children = new Map<string, FakeFileHandle | FakeDirectoryHandle>();
  permission: 'granted' | 'prompt' | 'denied' = 'granted';
  grantOnRequest: 'granted' | 'denied' = 'granted';

  constructor(readonly name: string) {}

  add(child: FakeFileHandle | FakeDirectoryHandle) {
    this.children.set(child.name, child);
    return child;
  }

  /** The path of `handle` inside this folder, or null when it is elsewhere. */
  async resolve(handle: unknown): Promise<string[] | null> {
    for (const child of this.children.values()) {
      if (child === handle) return [child.name];
      if (child instanceof FakeDirectoryHandle) {
        const inner = await child.resolve(handle);
        if (inner) return [child.name, ...inner];
      }
    }
    return null;
  }

  async *values() {
    if (this.permission !== 'granted') throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    yield* this.children.values();
  }

  async queryPermission() {
    return this.permission;
  }

  async requestPermission() {
    this.permission = this.grantOnRequest;
    return this.permission;
  }
}
