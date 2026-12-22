/** The part of YouTube's IFrame Player API the app uses. */
export interface YouTubePlayerApi {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
}

interface YouTubeApi {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: { onReady(): void; onError(): void };
    },
  ) => YouTubePlayerApi;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YouTubeApi> | undefined;

/** Loads the API script once, the first time a YouTube video is previewed. */
export function loadYouTubeApi(): Promise<YouTubeApi> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error('YouTube player unavailable'));
    };
    document.head.append(script);
  });
  return loading;
}
