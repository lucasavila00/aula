// The worker of a voice that speaks a text: it gets the files of the voice, and speaks one sentence at a time for the page
// (page-voice.ts), in the order of the requests. When the voice has threads, each other thread is a worker with this script too.

import { compiledWasm } from "./compiled-wasm.ts";
import type { SpokenText, VoiceOptions } from "./generated/text-voice.ts";
import { type FileStore, keptFile, keptResponse } from "./kept-files.ts";
import { loadFile } from "./load-file.ts";
import { serveWorker, type WorkerScope } from "./page-worker.ts";
import { TextVoice } from "./text-voice.ts";
import { runThread, voiceExports, type VoiceThread, voiceWithThreads } from "./voice-module.ts";

/** Page to worker. */
export type ToTextVoice =
  /** The first message: the voice, and its WebAssembly file. */
  | { readonly kind: "open"; readonly options: VoiceOptions; readonly module: VoiceModule }
  /** The first and only message of a worker that is a thread of the voice of another worker. */
  | { readonly kind: "thread"; readonly thread: VoiceThread }
  /** Asks for the sentence `sentence` of the text `id`. */
  | {
      readonly kind: "speak";
      readonly id: number;
      readonly text: SpokenText;
      readonly sentence: number;
      /** The sample of the sound of the page where the sentence starts. Null: the page wants its samples. */
      readonly start: number | null | undefined;
    };

/** The WebAssembly file of a voice: its URL, and the number of its threads when it is the one with threads. */
export interface VoiceModule {
  readonly url: string;
  readonly threads: number | null | undefined;
}

/** The speech of one sentence for the page: its samples, or the piece of a sound that the output plays. */
export interface SpokenSentence {
  readonly sentences: number;
  readonly length: number;
  readonly samples: Float32Array<ArrayBuffer> | null | undefined;
  readonly bytes: Uint8Array<ArrayBuffer> | null | undefined;
}

/** Worker to page: the voice needs a worker for a thread, the voice is open, the speech of a sentence, or the error of aula for the voice or for the text. */
export type FromTextVoice =
  | { readonly kind: "thread"; readonly thread: VoiceThread }
  | { readonly kind: "ready" }
  | { readonly kind: "sentence"; readonly sound: SpokenSentence }
  | { readonly kind: "refused"; readonly message: string };

/** Runs the voice in the worker of `scope`: the script of the worker calls it one time. `store` keeps its files, and `get`
 * downloads them. */
export function serveTextVoice(
  scope: WorkerScope<ToTextVoice, FromTextVoice>,
  store: FileStore,
  get: (url: string) => Promise<Response>,
): void {
  const post = (message: FromTextVoice, transfer: Transferable[]): void => {
    scope.postMessage(message, transfer);
  };
  let voice: TextVoice | null | undefined = null;
  const open = async (options: VoiceOptions, { url, threads }: VoiceModule): Promise<void> => {
    const compiled = await loadFile(url, async () => compiledWasm(await get(url)));
    const start = (thread: VoiceThread): void => {
      post({ kind: "thread", thread }, []);
    };
    const exports = await (threads == null ? voiceExports(compiled) : voiceWithThreads(compiled, threads, start));
    const opened = await TextVoice.open(exports, options, (file) =>
      keptFile(store, file, keptResponse(store, file.url, get)),
    );
    if (opened._tag === "Left") {
      post({ kind: "refused", message: opened.left }, []);
      return;
    }
    voice = opened.right;
    post({ kind: "ready" }, []);
  };
  serveWorker(scope, (message) => {
    if (message.kind === "open") {
      void open(message.options, message.module);
      return;
    }
    if (message.kind === "thread") {
      void runThread(message.thread);
      return;
    }
    if (voice == null) throw new Error("the page asked for a sentence before the voice was ready");
    const { id, text, sentence, start } = message;
    const spoken = voice.speak(id, text, sentence);
    if (spoken._tag === "Left") {
      post({ kind: "refused", message: spoken.left }, []);
      return;
    }
    const { samples, sentences } = spoken.right;
    const { length } = samples;
    if (start == null) {
      post({ kind: "sentence", sound: { sentences, length, samples, bytes: null } }, [samples.buffer]);
      return;
    }
    const bytes = voice.pack(start);
    post({ kind: "sentence", sound: { sentences, length, samples: null, bytes } }, [bytes.buffer]);
  });
}
