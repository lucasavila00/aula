// The page's side of the worker of a voice (voice-worker.ts): the page gives it the weights, and hears its errors.

import type { After } from "aula-ui/crash";

import { hearWorker, type PageWorker } from "./page-worker.ts";
import type { ToVoiceWorker } from "./voice-worker.ts";

/** What a voice needs. */
interface VoiceParts {
  /** The worker, whose script calls `serveVoice`, and the URL of that script. */
  worker: PageWorker<ToVoiceWorker, never>;
  script: string;
  /** The clock of the page. */
  after: After;
  /** The weight file of the voice (`keptFile`). Its bytes move to the worker. */
  weights: Promise<Uint8Array<ArrayBuffer>>;
  /** The port where the voice speaks. The other port of the channel is for `voiceAt`. */
  port: MessagePort;
  /** Gets the first error of the worker, which stops it. */
  failed: (error: Error) => void;
}

/** A voice that opens in its worker. */
interface OpenedVoice {
  /** Resolves when the worker has the weights: `Voice.ready` says when the voice can speak. */
  readonly opened: Promise<void>;
  /** Stops the worker. */
  readonly stop: () => void;
}

/** Opens a voice. */
export function openVoice({ worker, script, after, weights, port, failed }: VoiceParts): OpenedVoice {
  const { listens, stop } = hearWorker({ worker, script, after, hear: () => undefined, failed });
  const give = async (): Promise<void> => {
    const bytes = await weights;
    await listens;
    worker.postMessage({ weights: bytes, port }, [bytes.buffer, port]);
  };
  return { opened: give(), stop };
}
