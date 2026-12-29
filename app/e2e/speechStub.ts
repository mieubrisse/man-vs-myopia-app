import type { Page } from '@playwright/test';

declare global {
  interface Window {
    /** Makes the page hear `transcript`, once the app is listening. */
    e2eSay: (transcript: string) => Promise<void>;
  }
}

/**
 * Replaces Chrome's speech recognition, which a headless browser lacks, before the app loads. It
 * keeps the behaviour the app depends on: without `continuous`, a session hears one utterance (an
 * interim result, then the final one) and ends, and the app has to start the next one itself.
 */
export const installSpeechStub = (page: Page) =>
  page.addInitScript(() => {
    const LISTENING_TIMEOUT_MS = 5_000;
    const EVENT_GAP_MS = 10;
    const pause = () => new Promise(resolve => setTimeout(resolve, EVENT_GAP_MS));

    let listening: FakeSpeechRecognition | null = null;
    const setListening = (session: FakeSpeechRecognition | null) => {
      listening = session;
    };

    class FakeSpeechRecognition {
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onresult: ((event: unknown) => void) | null = null;

      start() {
        if (listening === this) {
          throw new DOMException('recognition has already started', 'InvalidStateError');
        }
        setListening(this);
        setTimeout(() => this.onstart?.(), 0);
      }

      stop() {
        if (listening !== this) return;
        setListening(null);
        setTimeout(() => this.onend?.(), 0);
      }
    }

    class FakeSpeechGrammarList {
      addFromString() {}
    }

    const emitResult = (session: FakeSpeechRecognition, transcript: string, isFinal: boolean) => {
      const result = Object.assign([{ transcript, confidence: 1 }], { isFinal });
      session.onresult?.({ resultIndex: 0, results: [result] });
    };

    window.e2eSay = async transcript => {
      const deadline = Date.now() + LISTENING_TIMEOUT_MS;
      while (!listening) {
        if (Date.now() > deadline) throw new Error(`Nothing was listening to "${transcript}"`);
        await pause();
      }
      const session = listening;
      await pause();
      if (session.interimResults) {
        emitResult(session, transcript, false);
        await pause();
      }
      emitResult(session, transcript, true);
      if (!session.continuous) session.stop();
    };

    Object.assign(window, {
      webkitSpeechRecognition: FakeSpeechRecognition,
      webkitSpeechGrammarList: FakeSpeechGrammarList,
      SpeechGrammarList: FakeSpeechGrammarList,
    });
  });
