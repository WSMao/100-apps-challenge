/**
 * AI chat voice input - shared types (spec #249, #272)
 * Path: src/ai/voice/types.ts
 */

/** Turns recorded speech into text. Gemini through `/api/ai`, or a fake in tests. */
export interface Transcriber {
  /** Resolves with the transcribed text (empty when no speech was heard). Aborting rejects with `AbortError`. */
  transcribe(audio: Blob, options?: { signal?: AbortSignal }): Promise<string>;
}

/** The model answered, but with nothing usable (blocked request). */
export class TranscriptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranscriptionError';
  }
}

/** Why the microphone could not record. */
export type MicrophoneProblem = 'permission-denied' | 'no-microphone' | 'unsupported' | 'recording-failed';

export class MicrophoneError extends Error {
  readonly kind: MicrophoneProblem;

  constructor(kind: MicrophoneProblem, message: string) {
    super(message);
    this.name = 'MicrophoneError';
    this.kind = kind;
  }
}

/** The browser's microphone (getUserMedia + MediaRecorder), or a fake in tests. */
export interface Microphone {
  /** Asks for the microphone (the first time the browser asks the user) and starts recording. Throws `MicrophoneError`. */
  start(): Promise<MicrophoneRecording>;
}

export interface MicrophoneRecording {
  /** Stops recording and releases the microphone; resolves with the recorded audio. */
  stop(): Promise<Blob>;
  /** Stops recording and releases the microphone, dropping the audio. */
  cancel(): void;
}
