// What the entry files of this package find in their scope: the names of the files that dist/index.js loads by their URL
// (scripts/bundle.ts), and the globals of an audio worklet, which the types of the browser do not have.

declare const AULA_VOICE_WORKER: string;
declare const AULA_VOICE_WORKLET: string;
declare const AULA_VOICE_MODULE: string;
declare const AULA_VOICE_THREADS_MODULE: string;

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => unknown): void;
