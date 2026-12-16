/**
 * AI chat - wait until the browser has had a chance to paint (spec #249 review)
 * Path: src/ai/chat/nextPaint.ts
 *
 * A tool batch runs synchronously. Without a yield, the "editing" status set just before it and
 * the "thinking" status set just after it fall into the same task, so the panel never paints
 * "editing". This resolves after the next frame (animation frame, then a task), or after
 * `MAX_WAIT_MS` when frames are paused (hidden tab), or after one task where there are no frames
 * (Node tests).
 */
const MAX_WAIT_MS = 50;

export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    const fallback = setTimeout(resolve, MAX_WAIT_MS);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });
}
