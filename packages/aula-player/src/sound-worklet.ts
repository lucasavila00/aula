// The script of the page's audio worklet, an entry file: `serveSound` of @beff/aula-voice makes the sound there. services.ts
// gives its URL to `soundOutput`.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { serveSound } from "@beff/aula-voice/prepared";

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => unknown): void;

serveSound({
  sampleRate,
  get currentFrame() {
    return currentFrame;
  },
  AudioWorkletProcessor,
  registerProcessor,
});
