/**
 * The app's one voice input (spec #249, #272): the browser microphone, the injected-or-Gemini
 * transcriber, and the app's chat session to send the text to. Created on first use.
 * Path: src/components/aiChat/appVoiceInput.ts
 */
import { getTranscriber } from '../../ai/aiServices.ts';
import { createBrowserMicrophone, createVoiceInput, type VoiceInput } from '../../ai/voice/index.ts';
import { getAppChatSession } from './appChatSession.ts';

let voice: VoiceInput | null = null;

export function getAppVoiceInput(): VoiceInput {
  return (voice ??= createVoiceInput({
    microphone: createBrowserMicrophone(),
    getTranscriber,
    send: (text) => {
      const session = getAppChatSession();
      if (session.state.get().running) return false; // the chat ignores a send while a response runs
      void session.send(text);
      return true;
    },
  }));
}
