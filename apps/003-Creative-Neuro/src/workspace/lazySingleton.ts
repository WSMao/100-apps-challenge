/**
 * Per-tab controllers (tabs, files) are created on first use. Concurrent first callers share one
 * creation, and React reads their status through `useControllerStatus`.
 */

import { useSyncExternalStore } from 'react';

export interface LazySingleton<T> {
  get(): Promise<T>;
  /** The instance if it already exists, without creating it. */
  peek(): T | null;
}

export function lazySingleton<T>(create: () => Promise<T>): LazySingleton<T> {
  let instance: T | null = null;
  let creating: Promise<T> | null = null;
  return {
    get() {
      if (instance) return Promise.resolve(instance);
      creating ??= create().then(
        (created) => {
          instance = created;
          return created;
        },
        (error: unknown) => {
          creating = null;
          throw error;
        }
      );
      return creating;
    },
    peek: () => instance,
  };
}

interface StatusSource<S> {
  getStatus(): S;
  subscribe(listener: () => void): () => void;
}

/** React binding for a lazily created controller's status; `fallback` until it exists. */
export function useControllerStatus<S>(controller: LazySingleton<StatusSource<S>>, fallback: S): S {
  return useSyncExternalStore(
    (listener) => {
      let unsubscribe: () => void = () => {};
      let active = true;
      void controller.get().then((source) => {
        if (active) unsubscribe = source.subscribe(listener);
        listener();
      });
      return () => {
        active = false;
        unsubscribe();
      };
    },
    () => controller.peek()?.getStatus() ?? fallback
  );
}
