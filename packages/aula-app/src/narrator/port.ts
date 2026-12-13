// The narrator of the build (src/build/): the page's narrator, over the port that the page gives
// to the build task. The build posts each request on the port, and the page posts the answers
// there (serve.ts): it runs each request as a cue task on the worker pool. A request is a speech
// (`speak`): the clock of a cue is its speech, so the build draws a chapter on the speeches of
// its cues. An error of the
// narrator stops the app: the port's listener throws it to the error handler of the build's
// worker, which gives it to the page.

import type { NarrationLanguage, Voice } from "@beff/aula-core";
import { type TextCue, VOICES } from "@beff/aula-narration";
import { DroppedCue, effectiveVoice, type VoiceChoice, type VoiceLike } from "@beff/aula-video";

import type { Speech } from "../capabilities.ts";
import { ForeignError } from "../crash.ts";
import type { SpeakRequest, NarratorAnswer } from "./protocol.ts";

/** The workers of the page that speak the cues: the workers of the pool for aula-voice, and the
 * Phonon workers for a Phonon voice (services.ts). The build has at most this many requests in
 * work, so no cue waits in the queue of the pool. */
export interface NarratorWorkers {
  aulaVoice: number;
  phonon: number;
}

/** The narrator at the other end of `port`, with the player's setting of the voice that `voices`
 * gives now (it changes with no reload), and the workers of the page. */
export function portNarrator(port: MessagePort, voices: () => VoiceChoice, workers: NarratorWorkers): VoiceLike {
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
  /** Posts a request for the speech of a cue and waits for its answer. */
  const ask = (
    {
      words,
      plain,
      sentences,
      sentencePause,
      language,
    }: { words: readonly string[] } & TextCue & {
        language?: NarrationLanguage;
      },
    voice: Voice,
  ): Promise<NarratorAnswer> =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      const text = { plain: [...plain], sentences: Array.from(sentences), sentencePause };
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      port.postMessage({ id, words, voice, language, text } satisfies SpeakRequest);
    });
  return {
    effective: (recommended, language) => effectiveVoice(recommended, voices(), language),
    workers: (voice) => (VOICES[voice].provider === "aula" ? workers.aulaVoice : workers.phonon),
    speak: async (cue, voice): Promise<Speech> => {
      const answer = await ask(cue, voice);
      if (answer.kind === "dropped") throw new DroppedCue(voice);
      if (answer.kind !== "speech") throw new Error(`the narrator answered ${answer.kind} to a speech`);
      return {
        samples: answer.samples,
        sampleRate: answer.sampleRate,
        words: answer.words,
        sentences: answer.sentences,
      };
    },
  };
}
