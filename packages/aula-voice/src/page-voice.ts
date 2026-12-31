// The page's side of a voice that speaks a text (text-voice-worker.ts): it asks the worker for one sentence at a time, and
// gives the samples to the output of the page. So a long text starts to play after its first sentence, and a stop only asks
// for no more sentences.

import { settled } from "aula-contract/either";

import { Answers } from "./answers.ts";
import type { SpokenText, VoiceOptions } from "./generated/text-voice.ts";
import { hearWorker, type PageWorker } from "./page-worker.ts";
import type { Voice } from "./public.ts";
import { keepRunning, placeOfSound, type SoundOutput } from "./sound-output.ts";
import type { SentenceSound } from "./text-voice.ts";
import type { FromTextVoice, ToTextVoice, VoiceModule } from "./text-voice-worker.ts";

/** What a voice uses of the page. */
export interface VoicePage {
  /** Starts a worker of the voice, whose script is at `script`. */
  readonly start: () => PageWorker<ToTextVoice, FromTextVoice>;
  readonly script: string;
  readonly module: VoiceModule;
  readonly output: SoundOutput;
  /** The samples as an audio buffer of the browser, `AUDIO_RATE` samples a second. */
  readonly buffer: (samples: Float32Array<ArrayBuffer>) => AudioBuffer;
  /** Resolves after `milliseconds`. */
  readonly wait: (milliseconds: number) => Promise<void>;
}

/** The samples in a second of the speech of `audio`: those that the model makes. */
export const AUDIO_RATE = 48_000;

/** The seconds of speech that the output has before the voice makes no more: a minute of it is about 11 MB. A page in the
 * background gets its turn one time a second or less often, and a slow computer needs some seconds for a long sentence. */
const AHEAD = 20;
/** The milliseconds between two looks at a text that plays. */
const LOOK = 250;

/** A text that plays. */
interface Playing {
  /** The number of its play command, and of its sound. */
  readonly id: number;
  readonly end: () => void;
  readonly fail: (error: unknown) => void;
  /** The last change of the sound: from audio time `time`, it plays from the sample `at`, or it is still there. */
  clock: { readonly time: number; readonly at: number; readonly moving: boolean };
  /** The samples of the whole text, when its last sentence is there. */
  length: number | null | undefined;
}

/** The voice in its worker, and its other threads in workers of their own: the speech of one sentence for each request. */
class VoiceCalls {
  readonly #page: VoicePage;
  /** The first one speaks, and gets the requests. The others are its threads. */
  readonly #workers: PageWorker<ToTextVoice, FromTextVoice>[] = [];
  /** The first one is that of the open of the voice. */
  readonly #answers = new Answers<SentenceSound | null | undefined>();
  /** Why the voice speaks no more: a worker stopped, or the page closed it. */
  #ended: Error | null | undefined = null;
  #texts = 0;
  /** Resolves when the voice can speak. */
  readonly ready: Promise<unknown>;

  constructor(page: VoicePage, options: VoiceOptions) {
    this.#page = page;
    this.ready = this.#answers.next();
    void this.#start({ kind: "open", options, module: page.module });
  }

  /** Starts a worker, and gives it its first message when its code runs. An error of one worker stops all of them. */
  async #start(first: ToTextVoice): Promise<void> {
    const worker = this.#page.start();
    this.#workers.push(worker);
    await hearWorker({
      worker,
      script: this.#page.script,
      hear: (message) => {
        if (this.#ended != null) return;
        if (message.kind === "thread") void this.#start(message);
        else if (message.kind === "refused") this.#answers.refuse(new Error(message.message));
        else this.#answers.give(message.kind === "sentence" ? message.sound : null);
      },
      failed: (error) => {
        this.end(error);
      },
    });
    worker.postMessage(first, []);
  }

  /** Stops the workers: `error` is the answer of each request from now on. */
  end(error: Error): void {
    if (this.#ended != null) return;
    this.#ended = error;
    for (const worker of this.#workers) worker.terminate();
    this.#answers.end(error);
  }

  /** Throws why the voice speaks no more, when it does not. */
  check(): void {
    if (this.#ended != null) throw this.#ended;
  }

  /** The speech of each sentence of `text`, at `rate` samples a second. */
  async *sentences(text: SpokenText, rate: number): AsyncGenerator<{ sound: SentenceSound; last: boolean }> {
    const id = ++this.#texts;
    for (let sentence = 0; ; sentence++) {
      this.check();
      this.#workers[0]?.postMessage({ kind: "speak", id, text, sentence, rate }, []);
      const sound = await this.#answers.next();
      if (sound == null) throw new Error("the worker gave no sound for a sentence");
      const last = sentence + 1 === sound.sentences;
      yield { sound, last };
      if (last) return;
    }
  }
}

/** The voice that `options` asks for, when it can speak. */
export async function pageVoice(page: VoicePage, options: VoiceOptions): Promise<Voice> {
  const calls = new VoiceCalls(page, options);
  const ready = await settled(calls.ready);
  if (ready._tag === "Left") {
    calls.end(new Error("the voice did not load"));
    throw ready.left;
  }
  const { output } = page;
  /** The number of the last command of the output. */
  let command = 0;
  let playing: Playing | null | undefined = null;

  const plays = (one: Playing): boolean => playing === one;

  const stop = (): void => {
    if (playing == null) return;
    const { end } = playing;
    playing = null;
    output.send({ kind: "pause", id: ++command });
    end();
  };
  output.listen((message) => {
    if (playing == null || message.id !== playing.id) return;
    if (message.kind === "segment") playing.clock = message;
    else if (message.at === playing.length) stop();
  });
  keepRunning(
    output,
    () => playing != null,
    (error) => playing?.fail(error),
  );
  /** Looks at the clock while `mine` plays: WebKit does not tell each change of it. */
  const watch = async (mine: Playing): Promise<void> => {
    while (plays(mine)) {
      output.check();
      await page.wait(LOOK);
    }
  };

  /** Gives the output each sentence of `text`, until `mine` does not play any more. The output drops those that played. */
  const play = async (mine: Playing, text: SpokenText): Promise<void> => {
    const rate = output.rate();
    let index = 0;
    let start = 0;
    /** The number and the end of each sentence that the output has. */
    let there: { readonly index: number; readonly limit: number }[] = [];
    const played = (): number => placeOfSound(mine.clock, output.now(), rate);
    for await (const { sound, last } of calls.sentences(text, rate)) {
      if (!plays(mine)) return;
      const { samples } = sound;
      const limit = start + samples.length;
      if (last) mine.length = limit;
      const pieces = [{ index, start, samples }];
      const now = played();
      const drop = there.filter((one) => one.limit <= now).map((one) => one.index);
      there = [...there.filter((one) => one.limit > now), { index, limit }];
      output.send({ kind: "audio", generation: mine.id, rate, pieces, drop, limit });
      if (index === 0) output.send({ kind: "play", id: mine.id, at: 0, limit });
      index++;
      start = limit;
      const isAhead = (): boolean => plays(mine) && start - played() > AHEAD * rate;
      if (!last) while (isAhead()) await page.wait(LOOK);
    }
  };

  return {
    speak: async (text, how) => {
      calls.check();
      stop();
      const ended = Promise.withResolvers<void>();
      const clock = { time: 0, at: 0, moving: false };
      const mine: Playing = { id: ++command, end: ended.resolve, fail: ended.reject, clock, length: null };
      playing = mine;
      // The first error ends the text. `resume` comes first: it must be inside the click.
      const work = async (): Promise<void> => {
        await Promise.all([output.resume(), output.loaded(), play(mine, { text, options: how }), watch(mine)]);
        await ended.promise;
      };
      const spoken = await settled(Promise.race([work(), ended.promise]));
      if (spoken._tag === "Right") return;
      if (plays(mine)) stop();
      throw spoken.left;
    },
    stop,
    audio: async (text, how) => {
      const parts: Float32Array[] = [];
      for await (const { sound } of calls.sentences({ text, options: how }, AUDIO_RATE)) parts.push(sound.samples);
      const samples = new Float32Array(parts.reduce((length, part) => length + part.length, 0));
      let at = 0;
      for (const part of parts) {
        samples.set(part, at);
        at += part.length;
      }
      return page.buffer(samples);
    },
    close: () => {
      stop();
      calls.end(new Error("the voice is closed: load it again with loadVoice"));
      void output.close();
    },
  };
}
