// The narrator of the build (src/build/): the page's narrator, over the port that the page gives
// to the build task. The build posts each request on the port, and the page posts the answers
// there (serve.ts): it runs each request as a cue task on the worker pool. A request is a speech
// (`speak`) or the clock of a cue with no audio (`time`, `timeAulaVoice`): the clock of a cue is
// the clock of its speech, so the build draws a chapter on it before its sound. An error of the
// narrator stops the app: the port's listener throws it to the error handler of the build's
// worker, which gives it to the page.

import type { Voice } from "@beff/aula-core";
import type { TextCue, Timing } from "@beff/aula-narration";
import { DroppedCue, effectiveVoice, type VoiceChoice, type VoiceLike } from "@beff/aula-project";

import type { Speech } from "../capabilities.ts";
import { ForeignError } from "../crash.ts";
import type { SpeakRequest, NarratorAnswer } from "./protocol.ts";

/** The narrator at the other end of `port`, with the player's setting of the voice that `voices`
 * gives now (it changes with no reload). */
export function portNarrator(port: MessagePort, voices: () => VoiceChoice): VoiceLike {
  let next = 0;
  /** The requests that wait for their answer: each one resolves its promise. */
  const waiting = new Map<number, (answer: NarratorAnswer) => void>();
  port.addEventListener("message", (event: MessageEvent<NarratorAnswer>) => {
    const message = event.data;
    // A cue that failed: it goes up to the error handler, which stops the app.
    if (message.kind === "error") {
      port.close();
      throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
    }
    const request = waiting.get(message.id);
    waiting.delete(message.id);
    request?.(message);
  });
  port.start();
  /** Posts a request of `kind` and waits for its answer. */
  const ask = (
    kind: SpeakRequest["kind"],
    { words, plain, sentences, sentencePause }: { words: readonly string[] } & TextCue,
    voice: Voice,
  ): Promise<NarratorAnswer> =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      const text = { plain: [...plain], sentences: Array.from(sentences), sentencePause };
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      port.postMessage({ id, kind, words, voice, text } satisfies SpeakRequest);
    });
  return {
    effective: (recommended) => effectiveVoice(recommended, voices()),
    speak: async (cue, voice): Promise<Speech> => {
      const answer = await ask("speak", cue, voice);
      if (answer.kind === "dropped") throw new DroppedCue(voice);
      if (answer.kind !== "speech") throw new Error(`the narrator answered ${answer.kind} to a speech`);
      return { samples: answer.samples, sampleRate: answer.sampleRate, words: answer.words };
    },
    time: async (cue, voice): Promise<Timing> => {
      const answer = await ask("time", cue, voice);
      if (answer.kind === "dropped") throw new DroppedCue(voice);
      if (answer.kind !== "timing") throw new Error(`the narrator answered ${answer.kind} to a clock`);
      return { samples: answer.samples, sampleRate: answer.sampleRate, words: answer.words };
    },
  };
}
