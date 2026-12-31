// The messages between a voice in its worker (voice-worker.ts) and the thread that asks it to speak, on a port of their own:
// that thread can be the page or another worker.

/** A voice in a worker. */
export interface Voice {
  /** Resolves when the voice is loaded. */
  ready: Promise<void>;
  /** The speech of a sentence, 48,000 samples a second. `sentence` is the list of `speak` of crates/aula-browser-voice, and
   * its buffer moves to the worker. The voice speaks the sentences in the order of the calls. */
  speak(sentence: Uint32Array<ArrayBuffer>): Promise<Float32Array<ArrayBuffer>>;
}

/** A message of the voice: it is loaded, or the speech of the oldest sentence with no answer. */
export type FromVoice = { kind: "ready" } | { kind: "speech"; samples: Float32Array<ArrayBuffer> };

/** The voice at the other end of `port`: the other port of the channel goes to `openVoice`. */
export function voiceAt(port: MessagePort): Voice {
  const ready = Promise.withResolvers<void>();
  const waiting: ((samples: Float32Array<ArrayBuffer>) => void)[] = [];
  port.addEventListener("message", ({ data }: MessageEvent<FromVoice>) => {
    if (data.kind === "ready") ready.resolve();
    else waiting.shift()?.(data.samples);
  });
  port.start();
  return {
    ready: ready.promise,
    speak: (sentence) => {
      const { promise, resolve } = Promise.withResolvers<Float32Array<ArrayBuffer>>();
      waiting.push(resolve);
      port.postMessage(sentence, [sentence.buffer]);
      return promise;
    },
  };
}
