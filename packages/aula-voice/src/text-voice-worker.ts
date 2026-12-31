// The worker of a voice that speaks a text: it gets the files of the voice, and speaks one sentence at a time for the page
// (page-voice.ts), in the order of the requests.

import { type Crash, onWorkerError } from "aula-ui/crash";

import { compiledWasm } from "./compiled-wasm.ts";
import type { SpokenText, VoiceOptions } from "./generated/text-voice.ts";
import { type FileStore, keptFile, keptResponse } from "./kept-files.ts";
import { loadFile } from "./load-file.ts";
import { type SentenceSound, TextVoice } from "./text-voice.ts";

/** Page to worker. */
export type ToTextVoice =
  /** The first message: the voice, and the URL of its WebAssembly file. */
  | { readonly kind: "open"; readonly options: VoiceOptions; readonly module: string }
  /** Asks for the sentence `sentence` of the text `id`. */
  | {
      readonly kind: "speak";
      readonly id: number;
      readonly text: SpokenText;
      readonly sentence: number;
      readonly rate: number;
    };

/** Worker to page: its code runs, the voice is open, the speech of a sentence, the error of aula for the voice or for the text,
 * or an error that stopped the worker. */
export type FromTextVoice =
  | { readonly kind: "listens" }
  | { readonly kind: "ready" }
  | { readonly kind: "sentence"; readonly sound: SentenceSound }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "crash"; readonly crash: Crash };

/** What the worker uses of its global scope. */
interface TextVoiceScope {
  readonly store: FileStore;
  readonly get: (url: string) => Promise<Response>;
  readonly post: (message: FromTextVoice, transfer: Transferable[]) => void;
  readonly listen: (listener: (message: ToTextVoice) => void) => void;
  readonly errors: Parameters<typeof onWorkerError>[0];
}

/** Runs the voice in a worker: the script of the worker calls it one time. */
export function serveTextVoice({ store, get, post, listen, errors }: TextVoiceScope): void {
  onWorkerError(errors, (crash) => {
    post({ kind: "crash", crash }, []);
  });
  let voice: TextVoice | null | undefined = null;
  const open = async (options: VoiceOptions, module: string): Promise<void> => {
    const compiled = await loadFile(module, async () => compiledWasm(await get(module)));
    const opened = await TextVoice.open(compiled, options, (file) =>
      keptFile(store, file, keptResponse(store, file.url, get)),
    );
    if (opened._tag === "Left") {
      post({ kind: "refused", message: opened.left }, []);
      return;
    }
    voice = opened.right;
    post({ kind: "ready" }, []);
  };
  listen((message) => {
    if (message.kind === "open") {
      void open(message.options, message.module);
      return;
    }
    if (voice == null) throw new Error("the page asked for a sentence before the voice was ready");
    const { id, text, sentence, rate } = message;
    const spoken = voice.speak(id, text, sentence, rate);
    if (spoken._tag === "Left") {
      post({ kind: "refused", message: spoken.left }, []);
      return;
    }
    post({ kind: "sentence", sound: spoken.right }, [spoken.right.samples.buffer]);
  });
  post({ kind: "listens" }, []);
}
