// An init script (`fakeVoice(page, controlledVoice, 0)`, fake-voice.ts) for the tests that hold or fail a speech. It puts
// a fake voice in the page. For each speech, it calls `window.narrate`, a function that the test exposes: the test can hold a
// speech (a slow voice) or fail it. The speech is silence.
//
// Playwright serializes the function into the page: it uses nothing from this module.

declare global {
  interface Window {
    /** The answer of the test to the sentence `index` (0: the first one that the page asks for) of `seconds` seconds:
     * null when the voice gives its speech, or the message of an error. */
    narrate(index: number, seconds: number): Promise<string | null | undefined>;
  }
}

export function controlledVoice(): void {
  let asked = 0;
  window.testVoice = async (length) => (await window.narrate(asked++, length / 48_000)) ?? new Float32Array(length);
}
