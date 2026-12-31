// The worker of a voice, the one copy of the model of the page: it gets the weights from the page (open-voice.ts), and speaks
// one sentence at a time for the thread at the other end of a port (voice-port.ts). The page does not import this file: only
// the script of the worker loads the voice.

import { type Crash, onWorkerError } from "aula-ui/crash";

import { type CompileWasm, PreparedVoice } from "./prepared-voice.ts";
import type { FromVoice } from "./voice-port.ts";

/** Page to worker, one time: the weights of the voice, and the port where it speaks. */
export interface ToVoiceWorker {
  readonly weights: Uint8Array<ArrayBuffer>;
  readonly port: MessagePort;
}

/** Worker to page: its code loaded, or an error stopped it. */
export type FromVoiceWorker = { readonly kind: "listens" } | { readonly kind: "crash"; readonly crash: Crash };

/** The part of a worker's global scope (`self`) that the worker of a voice uses. */
export interface VoiceScope {
  postMessage(message: FromVoiceWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ToVoiceWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
}

/** Runs the voice in the worker of `scope`: the script of the worker calls it one time. `wasm` gives the compiled module of
 * a file of this package. */
export function serveVoice(scope: VoiceScope, wasm: CompileWasm): void {
  const post = (message: FromVoiceWorker): void => {
    scope.postMessage(message, []);
  };
  onWorkerError(scope, (crash) => {
    post({ kind: "crash", crash });
  });
  scope.addEventListener("message", ({ data }) => {
    void speakAt(data, wasm);
  });
  post({ kind: "listens" });
}

/** Loads the voice of `weights`, and speaks each sentence that comes on `port`. */
async function speakAt({ weights, port }: ToVoiceWorker, wasm: CompileWasm): Promise<void> {
  const voice = await PreparedVoice.load(wasm, weights);
  const post = (message: FromVoice, transfer: Transferable[]): void => {
    port.postMessage(message, transfer);
  };
  port.addEventListener("message", ({ data }: MessageEvent<Uint32Array>) => {
    const samples = voice.speak(data);
    post({ kind: "speech", samples }, [samples.buffer]);
  });
  port.start();
  post({ kind: "ready" }, []);
}
