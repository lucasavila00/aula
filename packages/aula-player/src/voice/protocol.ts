// The messages between the paint worker and the voice worker of a page whose browser speaks, on a port of their own.

/** The voice of the page, as the paint worker uses it. */
export interface Voice {
  /** Resolves when the voice is loaded. */
  ready: Promise<void>;
  /** The speech of a sentence (`SpokenSentence.sentence` of aula-engine), 24,000 samples a second. The voice speaks the
   * sentences in the order of the calls. */
  speak(sentence: Uint32Array<ArrayBuffer>): Promise<Float32Array<ArrayBuffer>>;
}

/** Voice worker to paint worker: the voice is loaded, or the speech of the oldest sentence with no answer. */
export type FromVoice = { kind: "ready" } | { kind: "speech"; samples: Float32Array<ArrayBuffer> };

/** The voice at the other end of `port`. */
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
