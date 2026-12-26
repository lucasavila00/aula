// An init script (`fakeVoice(page, controlledVoice, 0)`, fake-voice.ts) for the tests that hold or fail a speech. It puts
// two things in the page:
//
// - A fake voice. For each speech, it calls `window.narrate`, a function that the test exposes: the test can hold a
//   speech (a slow voice) or fail it. The speech is silence.
// - A record of each sound of the video that the page starts (`window.sounds`): the time
//   (`performance.now()`) when the sound starts to play. The player's audio worklet says it: a
//   segment of its clock where the position moves.
//
// Playwright serializes the function into the page: it uses nothing from this module.

declare global {
  interface Window {
    /** The answer of the test to the sentence `index` (0: the first one that the page asks for) of `seconds` seconds:
     * null when the voice gives its speech, or the message of an error. */
    narrate(index: number, seconds: number): Promise<string | null | undefined>;
    /** The time when each sound of the video starts to play, in `performance.now()` milliseconds. */
    sounds: number[];
  }
}

export function controlledVoice(): void {
  let asked = 0;
  window.testVoice = async (length) => (await window.narrate(asked++, length / 24_000)) ?? new Float32Array(length);
  window.sounds = [];
  // Each start of the sound: a segment of the clock of the player's worklet where the position
  // moves, from audio time `time`.
  class Watched extends AudioWorkletNode {
    constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions | null | undefined) {
      super(context, name, options == null ? undefined : options);
      if (name !== "aula-player") return;
      this.port.addEventListener(
        "message",
        (event: MessageEvent<{ kind: string; moving?: boolean | null | undefined; time: number }>) => {
          if (event.data.kind !== "segment" || !event.data.moving) return;
          window.sounds.push(window.performance.now() + Math.max(0, event.data.time - context.currentTime) * 1000);
        },
      );
    }
  }
  Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
}
