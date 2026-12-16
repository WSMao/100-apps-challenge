/**
 * #272 — Voice input (spec #249): hold to record, release to transcribe and send. Problems are
 * reported as a notice and nothing is sent.
 * Public seam: `createVoiceInput` with a fake microphone (the browser boundary) and a fake
 * transcriber (the network boundary).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createVoiceInput,
  MicrophoneError,
  type Microphone,
  type Transcriber,
} from '../src/ai/voice/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';

const speech = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });

function fakeMicrophone(start: () => Promise<Blob | never> = async () => speech) {
  const log: string[] = [];
  const microphone: Microphone = {
    async start() {
      log.push('start');
      const audio = await start();
      return {
        async stop() {
          log.push('stop');
          return audio;
        },
        cancel() {
          log.push('cancel');
        },
      };
    },
  };
  return { microphone, log };
}

function fakeTranscriber(transcribe: Transcriber['transcribe']) {
  return { transcribe: vi.fn(transcribe) };
}

function setup({
  microphone = fakeMicrophone().microphone,
  transcriber = fakeTranscriber(async () => 'add a rectangle'),
  accepted = true,
}: { microphone?: Microphone; transcriber?: Transcriber; accepted?: boolean } = {}) {
  let time = 0;
  const send = vi.fn(() => accepted);
  const voice = createVoiceInput({ microphone, getTranscriber: () => transcriber, send, now: () => time });
  return { voice, send, transcriber, advance: (ms: number) => (time += ms) };
}

describe('#272 voice input: hold, speak, release', () => {
  it('records while held, then transcribes the audio and sends the text', async () => {
    const { voice, send, transcriber, advance } = setup();

    await voice.press();
    expect(voice.state.get().phase).toBe('recording');
    advance(1500);
    const released = voice.release();
    expect(voice.state.get().phase).toBe('transcribing');
    await released;

    expect(transcriber.transcribe).toHaveBeenCalledWith(speech, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(send).toHaveBeenCalledWith('add a rectangle');
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: null });
  });

  it('a tap shorter than a moment sends nothing and says to hold the button', async () => {
    const { voice, send, transcriber, advance } = setup();

    await voice.press();
    advance(100);
    await voice.release();

    expect(transcriber.transcribe).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind: 'too-short' } });
  });

  it('released before the microphone is ready (first-use permission prompt): stops the microphone, records nothing', async () => {
    let grant!: () => void;
    const { microphone, log } = fakeMicrophone(() => new Promise<Blob>((resolve) => (grant = () => resolve(speech))));
    const { voice, send } = setup({ microphone });

    const pressed = voice.press();
    expect(voice.state.get().phase).toBe('starting');
    await voice.release();
    grant();
    await pressed;

    expect(log).toEqual(['start', 'cancel']);
    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind: 'too-short' } });
  });

  it('no speech heard: nothing is sent and the user is told', async () => {
    const { voice, send, advance } = setup({ transcriber: fakeTranscriber(async () => '  ') });

    await voice.press();
    advance(1000);
    await voice.release();

    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get().notice).toEqual({ kind: 'no-speech' });
  });

  it('a new press clears the previous notice', async () => {
    const { voice, advance } = setup();
    await voice.press();
    await voice.release();
    expect(voice.state.get().notice).not.toBeNull();

    await voice.press();
    expect(voice.state.get()).toEqual({ phase: 'recording', notice: null });
    advance(1000);
    await voice.release();
  });
});

describe('voice input: the chat cannot take the transcript (#249 review)', () => {
  it('a transcript the chat refuses (a response is running) is not dropped silently: the notice keeps the text', async () => {
    const { voice, send, advance } = setup({ accepted: false });

    await voice.press();
    advance(1500);
    await voice.release();

    expect(send).toHaveBeenCalledWith('add a rectangle');
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind: 'not-sent', text: 'add a rectangle' } });
  });
});

describe('#272 voice input: microphone problems', () => {
  it.each(['permission-denied', 'no-microphone', 'unsupported', 'recording-failed'] as const)(
    '%s → a notice, nothing recorded or sent',
    async (kind) => {
      const { microphone } = fakeMicrophone(async () => {
        throw new MicrophoneError(kind, 'browser said no');
      });
      const { voice, send } = setup({ microphone });

      await voice.press();
      await voice.release();

      expect(send).not.toHaveBeenCalled();
      expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind } });
    },
  );
});

describe('#272 voice input: transcription errors', () => {
  it('an AI proxy failure is shown with its code and nothing is sent', async () => {
    const transcriber = fakeTranscriber(async () => {
      throw new AiProxyError('no-key', 'Set GEMINI_API_KEY');
    });
    const { voice, send, advance } = setup({ transcriber });

    await voice.press();
    advance(1000);
    await voice.release();

    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind: 'transcription-failed', code: 'no-key' } });
  });

  it('any other failure is shown as a transcription failure', async () => {
    const transcriber = fakeTranscriber(async () => {
      throw new Error('boom');
    });
    const { voice, send, advance } = setup({ transcriber });

    await voice.press();
    advance(1000);
    await voice.release();

    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: { kind: 'transcription-failed' } });
  });

  it('cancel while transcribing aborts it quietly and sends nothing', async () => {
    const transcriber = fakeTranscriber(
      (_audio, { signal } = {}) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
        ),
    );
    const { voice, send, advance } = setup({ transcriber });

    await voice.press();
    advance(1000);
    const released = voice.release();
    voice.cancel();
    await released;

    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: null });
  });

  it('cancel while recording stops the microphone without transcribing', async () => {
    const { microphone, log } = fakeMicrophone();
    const { voice, send, transcriber } = setup({ microphone });

    await voice.press();
    voice.cancel();

    expect(log).toEqual(['start', 'cancel']);
    expect(transcriber.transcribe).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(voice.state.get()).toEqual({ phase: 'idle', notice: null });
  });
});
