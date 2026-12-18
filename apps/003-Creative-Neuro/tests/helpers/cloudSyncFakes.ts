/** Test doubles for the system boundaries of cloud sync (#323): the network and timers. */
import type { NetworkMonitor } from '../../src/cloud/networkMonitor.ts';
import type { SyncTimers } from '../../src/cloud/syncedCloudRepository.ts';

export function createFakeNetwork(online = true): NetworkMonitor & { set(next: boolean): void } {
  let current = online;
  const listeners = new Set<() => void>();
  return {
    isOnline: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      if (next === current) return;
      current = next;
      listeners.forEach((l) => l());
    },
  };
}

/** Timers that only fire when the test says so. */
export function createManualTimers(): SyncTimers & { pending(): number; fireNext(): void } {
  let nextId = 1;
  const queue = new Map<number, () => void>();
  return {
    setTimeout(fn) {
      const id = nextId++;
      queue.set(id, fn);
      return id;
    },
    clearTimeout(handle) {
      queue.delete(handle as number);
    },
    pending: () => queue.size,
    fireNext() {
      const [id, fn] = [...queue.entries()][0] ?? [];
      if (id === undefined) return;
      queue.delete(id);
      fn!();
    },
  };
}
