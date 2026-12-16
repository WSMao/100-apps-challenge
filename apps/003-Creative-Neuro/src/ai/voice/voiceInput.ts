/**
 * AI chat voice input - hold to talk (spec #249, #272)
 * Path: src/ai/voice/voiceInput.ts
 *
 * `press()` starts the microphone, `release()` stops it, transcribes the audio and hands the text
 * to `send`. Anything that goes wrong ends in `notice` and sends nothing; a transcript the chat
 * refuses ends in a `not-sent` notice that keeps the text. The panel reads `state`.
 */
import type { AiProxyErrorCode } from '../aiProxyContract.ts';
import { AiProxyError } from '../aiProxyClient.ts';
import { observableValue, type ObservableValue } from '../../utils/observableValue.ts';
import { MIN_RECORDING_MS } from './voiceConfig.ts';
import { MicrophoneError, type Microphone, type MicrophoneProblem, type MicrophoneRecording, type Transcriber } from './types.ts';

/** What to tell the user after a press. */
export type VoiceNotice =
  | { kind: MicrophoneProblem }
  /** Released too soon (a tap, or the permission prompt was answered): hold while speaking. */
  | { kind: 'too-short' }
  | { kind: 'no-speech' }
  | { kind: 'transcription-failed'; code?: AiProxyErrorCode }
  /** The chat did not take the transcript (a response was running); `text` is what was said. */
  | { kind: 'not-sent'; text: string };

export interface VoiceInputState {
  /** starting: waiting for the microphone (and, the first time, the user's permission). */
  phase: 'idle' | 'starting' | 'recording' | 'transcribing';
  notice: VoiceNotice | null;
}

export interface VoiceInput {
  state: ObservableValue<VoiceInputState>;
  /** Starts recording (ignored unless idle). Resolves once the microphone is on, or has failed. */
  press(): Promise<void>;
  /** Stops recording; resolves once the text is sent, or the notice is set. */
  release(): Promise<void>;
  /** Drops the recording or the transcription in progress; sends nothing, says nothing. */
  cancel(): void;
}

export interface VoiceInputOptions {
  microphone: Microphone;
  /** Asked at each release, so a transcriber injected later (tests) is used. */
  getTranscriber: () => Transcriber;
  /** Called with the transcribed text, to send it as a chat message. False when the chat did not take it. */
  send: (text: string) => boolean;
  /** Clock (tests). Default `Date.now`. */
  now?: () => number;
}

export function createVoiceInput({ microphone, getTranscriber, send, now = Date.now }: VoiceInputOptions): VoiceInput {
  const state = observableValue<VoiceInputState>({ phase: 'idle', notice: null });
  const set = (phase: VoiceInputState['phase'], notice: VoiceNotice | null = null) => state.set({ phase, notice });

  /** Each press gets a new attempt; a cancel or a later press makes older ones stale. */
  let attempt = 0;
  let recording: MicrophoneRecording | null = null;
  let startedAt = 0;
  let releasedEarly = false;
  let transcription: AbortController | null = null;

  return {
    state,
    async press() {
      if (state.get().phase !== 'idle') return;
      const mine = ++attempt;
      releasedEarly = false;
      set('starting');
      let started: MicrophoneRecording;
      try {
        started = await microphone.start();
      } catch (error) {
        if (mine !== attempt) return;
        set('idle', { kind: error instanceof MicrophoneError ? error.kind : 'recording-failed' });
        return;
      }
      if (mine !== attempt || releasedEarly) {
        started.cancel();
        if (mine === attempt) set('idle', { kind: 'too-short' });
        return;
      }
      recording = started;
      startedAt = now();
      set('recording');
    },

    async release() {
      const { phase } = state.get();
      if (phase === 'starting') {
        releasedEarly = true;
        return;
      }
      if (phase !== 'recording' || !recording) return;
      const mine = attempt;
      const current = recording;
      recording = null;
      if (now() - startedAt < MIN_RECORDING_MS) {
        current.cancel();
        set('idle', { kind: 'too-short' });
        return;
      }
      set('transcribing');
      let audio: Blob;
      try {
        audio = await current.stop();
      } catch {
        if (mine === attempt) set('idle', { kind: 'recording-failed' });
        return;
      }
      if (mine !== attempt) return;
      if (audio.size === 0) {
        set('idle', { kind: 'too-short' });
        return;
      }

      const controller = (transcription = new AbortController());
      let text: string;
      try {
        text = (await getTranscriber().transcribe(audio, { signal: controller.signal })).trim();
      } catch (error) {
        if (mine !== attempt || controller.signal.aborted) return;
        set('idle', {
          kind: 'transcription-failed',
          ...(error instanceof AiProxyError ? { code: error.code } : {}),
        });
        return;
      } finally {
        if (transcription === controller) transcription = null;
      }
      if (mine !== attempt) return;
      if (!text) {
        set('idle', { kind: 'no-speech' });
        return;
      }
      set('idle');
      if (!send(text)) set('idle', { kind: 'not-sent', text });
    },

    cancel() {
      attempt++;
      recording?.cancel();
      recording = null;
      transcription?.abort();
      transcription = null;
      set('idle');
    },
  };
}
