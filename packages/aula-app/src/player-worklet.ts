// The entry of the player's audio worklet (worklet.ts): it registers the processor on the globals
// of the audio worklet scope. webaudio.ts loads it with `audioWorklet.addModule`.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { PROCESSOR, playerProcessor } from "./worklet.ts";

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => unknown): void;

registerProcessor(
  PROCESSOR,
  playerProcessor(
    {
      sampleRate,
      get currentFrame() {
        return currentFrame;
      },
    },
    AudioWorkletProcessor,
  ),
);
