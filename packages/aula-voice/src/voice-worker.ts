// The worker of a voice, the one copy of the model of the page: it gets the weights from the page (open-voice.ts), and speaks
// one sentence at a time for the thread at the other end of a port (voice-port.ts). The page does not import this file: only
// the script of the worker loads the voice.

import { serveWorker, type WorkerScope } from "./page-worker.ts";
import { type CompileWasm, PreparedVoice } from "./prepared-voice.ts";
import type { FromVoice } from "./voice-port.ts";

/** Page to worker, one time: the weights of the voice, and the port where it speaks. */
export interface ToVoiceWorker {
  readonly weights: Uint8Array<ArrayBuffer>;
  readonly port: MessagePort;
}

/** The part of a worker's global scope (`self`) that the worker of a voice uses. */
export type VoiceScope = WorkerScope<ToVoiceWorker, never>;

/** Runs the voice in the worker of `scope`: the script of the worker calls it one time. `wasm` gives the compiled module of
 * a file of this package. */
export function serveVoice(scope: VoiceScope, wasm: CompileWasm): void {
  serveWorker(scope, (message) => {
    void speakAt(message, wasm);
  });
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
