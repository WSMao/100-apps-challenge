/**
 * #272 — The browser microphone (spec #249): getUserMedia + MediaRecorder, with the browser's
 * failures turned into the problems the panel explains (permission denied, no microphone, ...).
 * Public seam: `createBrowserMicrophone({ mediaDevices, MediaRecorder })` with fake browser APIs.
 * The real microphone is exercised by the E2E step (Chrome's fake audio device).
 */
import { describe, it, expect } from 'vitest';
import { createBrowserMicrophone, MicrophoneError } from '../src/ai/voice/index.ts';

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

function fakeStream() {
  const track = new FakeTrack();
  return { track, stream: { getTracks: () => [track] } as unknown as MediaStream };
}

function fakeRecorderClass(supported: string[] = ['audio/webm;codecs=opus']) {
  const created: FakeRecorder[] = [];
  class FakeRecorder {
    static isTypeSupported(type: string) {
      return supported.includes(type);
    }
    state: 'inactive' | 'recording' = 'inactive';
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    mimeType: string;
    constructor(
      public stream: MediaStream,
      options?: { mimeType?: string },
    ) {
      this.mimeType = options?.mimeType ?? 'audio/webm';
      created.push(this);
    }
    start() {
      this.state = 'recording';
      this.ondataavailable?.({ data: new Blob(['ab'], { type: this.mimeType }) });
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['cd'], { type: this.mimeType }) });
      queueMicrotask(() => this.onstop?.());
    }
  }
  return { Recorder: FakeRecorder as unknown as typeof MediaRecorder, created };
}

const denied = (name: string) => ({
  getUserMedia: async () => {
    throw new DOMException('no', name);
  },
});

describe('#272 browser microphone', () => {
  it('records audio until stopped, then releases the microphone', async () => {
    const { stream, track } = fakeStream();
    const { Recorder, created } = fakeRecorderClass();
    const microphone = createBrowserMicrophone({ mediaDevices: { getUserMedia: async () => stream }, MediaRecorder: Recorder });

    const recording = await microphone.start();
    const audio = await recording.stop();

    expect(created[0].mimeType).toBe('audio/webm;codecs=opus');
    expect(audio.type).toBe('audio/webm;codecs=opus');
    expect(await audio.text()).toBe('abcd');
    expect(track.stopped).toBe(true);
  });

  it('cancel releases the microphone', async () => {
    const { stream, track } = fakeStream();
    const { Recorder } = fakeRecorderClass();
    const microphone = createBrowserMicrophone({ mediaDevices: { getUserMedia: async () => stream }, MediaRecorder: Recorder });

    (await microphone.start()).cancel();

    expect(track.stopped).toBe(true);
  });

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['SecurityError', 'permission-denied'],
    ['NotFoundError', 'no-microphone'],
    ['OverconstrainedError', 'no-microphone'],
    ['NotReadableError', 'recording-failed'],
  ])('getUserMedia %s → %s', async (name, kind) => {
    const microphone = createBrowserMicrophone({ mediaDevices: denied(name), MediaRecorder: fakeRecorderClass().Recorder });

    const error = await microphone.start().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MicrophoneError);
    expect((error as MicrophoneError).kind).toBe(kind);
  });

  it('no getUserMedia or no MediaRecorder (old browser, insecure page) → unsupported', async () => {
    const noMedia = createBrowserMicrophone({ mediaDevices: undefined, MediaRecorder: fakeRecorderClass().Recorder });
    const noRecorder = createBrowserMicrophone({ mediaDevices: { getUserMedia: async () => fakeStream().stream }, MediaRecorder: undefined });

    for (const microphone of [noMedia, noRecorder]) {
      const error = await microphone.start().catch((e: unknown) => e);
      expect((error as MicrophoneError).kind).toBe('unsupported');
    }
  });
});
