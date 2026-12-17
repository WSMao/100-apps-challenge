/** Whether the browser can reach the network (#323). A system boundary: tests inject a fake. */
export interface NetworkMonitor {
  isOnline(): boolean;
  /** Calls `listener` whenever the browser goes online or offline. */
  subscribe(listener: () => void): () => void;
}

export function createBrowserNetworkMonitor(win: Window = window): NetworkMonitor {
  return {
    isOnline: () => win.navigator.onLine,
    subscribe(listener) {
      win.addEventListener('online', listener);
      win.addEventListener('offline', listener);
      return () => {
        win.removeEventListener('online', listener);
        win.removeEventListener('offline', listener);
      };
    },
  };
}
