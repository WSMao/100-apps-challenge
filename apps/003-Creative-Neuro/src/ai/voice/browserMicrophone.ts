/**
 * The browser's microphone (spec #249, #272): getUserMedia + MediaRecorder behind `Microphone`.
 * The browser's failures become `MicrophoneError` kinds the panel explains.
 * Path: src/ai/voice/browserMicrophone.ts
 */
import { PREFERRED_AUDIO_TYPES } from './voiceConfig.ts';
import { MicrophoneError, type Microphone, type MicrophoneProblem } from './types.ts';

export interface BrowserMicrophoneApis {
  /** `navigator.mediaDevices`; undefined on old browsers and insecure (non-HTTPS, non-localhost) pages. */
  mediaDevices: Pick<MediaDevices, 'getUserMedia'> | undefined;
  MediaRecorder: typeof MediaRecorder | undefined;
}

function browserApis(): BrowserMicrophoneApis {
  return {
    mediaDevices: typeof navigator === 'undefined' ? undefined : navigator.mediaDevices,
    MediaRecorder: typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder,
  };
}

/** `apis` replaces the browser's (tests); read at each start by default. */
export function createBrowserMicrophone(apis?: BrowserMicrophoneApis): Microphone {
  return {
    async start() {
      const { mediaDevices, MediaRecorder: Recorder } = apis ?? browserApis();
      if (!mediaDevices?.getUserMedia || !Recorder) {
        throw new MicrophoneError('unsupported', 'This page cannot use getUserMedia / MediaRecorder.');
      }
      let stream: MediaStream;
      try {
        stream = await mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        throw new MicrophoneError(problemOf(error), `getUserMedia failed: ${String(error)}`);
      }
      const release = () => stream.getTracks().forEach((track) => track.stop());

      let recorder: MediaRecorder;
      try {
        const mimeType = PREFERRED_AUDIO_TYPES.find((type) => Recorder.isTypeSupported?.(type));
        recorder = new Recorder(stream, mimeType ? { mimeType } : undefined);
        const chunks: Blob[] = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        const stopped = new Promise<Blob>((resolve) => {
          recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
        });
        recorder.start();
        return {
          async stop() {
            if (recorder.state !== 'inactive') recorder.stop();
            release();
            return stopped;
          },
          cancel() {
            recorder.ondataavailable = null;
            if (recorder.state !== 'inactive') recorder.stop();
            release();
          },
        };
      } catch (error) {
        release();
        throw new MicrophoneError('recording-failed', `MediaRecorder failed: ${String(error)}`);
      }
    },
  };
}

function problemOf(error: unknown): MicrophoneProblem {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'permission-denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'no-microphone';
  if (name === 'TypeError' || name === 'NotSupportedError') return 'unsupported';
  return 'recording-failed';
}
