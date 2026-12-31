// The sound output of @beff/aula-voice with no browser: the real processor of the audio worklet, on fake globals of the
// worklet scope.

import { type FromOutput, serveSound, type ToOutput } from "@beff/aula-voice/prepared";

type Scope = Parameters<typeof serveSound>[0];
type Processor = InstanceType<Parameters<Scope["registerProcessor"]>[1]>;

/** The processor at `rate` samples a second. `heard` gets each message of it. */
export function soundProcessor(
  rate: number,
  heard: (message: FromOutput) => void,
): {
  send: (message: ToOutput) => void;
  /** The next `count` samples of the output. */
  render: (count: number) => Float32Array;
} {
  const listeners: ((event: MessageEvent<ToOutput>) => void)[] = [];
  const made: Processor[] = [];
  const scope = {
    sampleRate: rate,
    currentFrame: 0,
    AudioWorkletProcessor: class {
      readonly port = {
        addEventListener: (_type: "message", listener: (event: MessageEvent<ToOutput>) => void) => {
          listeners.push(listener);
        },
        start: () => undefined,
        postMessage: heard,
      };
    },
    registerProcessor: (_name: string, one: new () => Processor) => {
      made.push(new one());
    },
  };
  serveSound(scope);
  return {
    send: (data) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the processor reads only `data`
      for (const listener of listeners) listener({ data } as MessageEvent<ToOutput>);
    },
    render: (count) => {
      const block = new Float32Array(count);
      made[0]?.process([], [[block]]);
      scope.currentFrame += count;
      return block;
    },
  };
}
