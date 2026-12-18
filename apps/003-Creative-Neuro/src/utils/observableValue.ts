/**
 * A value that tells its subscribers when it changes, readable from React with `useObservable`
 * (#177). The one shape behind controller statuses, the storage health and pending dialogs.
 */

import { useSyncExternalStore } from 'react';

export interface ObservableValue<T> {
  get(): T;
  /** Notifies subscribers unless `next` is the current value. */
  set(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function observableValue<T>(initial: T): ObservableValue<T> {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next) {
      if (Object.is(next, current)) return;
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useObservable<T>(value: ObservableValue<T>): T {
  return useSyncExternalStore(value.subscribe, value.get, value.get);
}
