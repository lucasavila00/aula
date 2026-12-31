// The page's side of the worker of a voice (voice-worker.ts): the page gives it the weights, and hears its errors.

import { type Crash, CrashError, workerCrash } from "aula-ui/crash";

import type { FromVoiceWorker, ToVoiceWorker } from "./voice-worker.ts";

/** The part of a Web Worker that the page uses. */
interface VoiceWorker {
  postMessage(message: ToVoiceWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromVoiceWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** What a voice needs. */
interface VoiceParts {
  /** The worker, whose script calls `serveVoice`, and the URL of that script. */
  worker: VoiceWorker;
  script: string;
  /** The weight file of the voice (`keptFile`). Its bytes move to the worker. */
  weights: Promise<Uint8Array<ArrayBuffer>>;
  /** The port where the voice speaks. The other port of the channel is for `voiceAt`. */
  port: MessagePort;
  /** Gets the first error of the worker, which stops it. */
  failed: (error: Error) => void;
}

/** Opens a voice. It ends when the worker has the weights: `Voice.ready` says when the voice can speak. */
export async function openVoice({ worker, script, weights, port, failed }: VoiceParts): Promise<void> {
  const listens = Promise.withResolvers<void>();
  let listening = false;
  let ended = false;
  const end = (crash: Crash): void => {
    if (ended) return;
    ended = true;
    worker.terminate();
    failed(new CrashError(crash));
  };
  worker.addEventListener("message", ({ data }) => {
    if (data.kind === "crash") {
      end(data.crash);
      return;
    }
    listening = true;
    listens.resolve();
  });
  worker.addEventListener("error", (event) => {
    end(workerCrash(event, script, listening));
  });
  const bytes = await weights;
  await listens.promise;
  worker.postMessage({ weights: bytes, port }, [bytes.buffer, port]);
}
